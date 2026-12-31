---
title: "HalfCube"
subtitle: "Handbook"
tagline: "A guide for everyone who works with HalfCube"
status: "Draft"
copyright: "© 2026 SushiFlux"
lang: "en"
---

# 1 About this handbook

This handbook explains how to work with HalfCube. It shows you every step, from installing the program to your first finished body.

## 1.1 Who the handbook is for and what it shows

HalfCube is a program for Windows that you use to design parts on the computer. This is called **CAD** (Computer-Aided Design). HalfCube is free to use and needs no account.

You work in two stages:

1. You draw a **sketch**. This is a flat drawing on a plane, for example a rectangle with fixed dimensions.
2. You pull the sketch up into a **body**. This is a part with length, width and height that you can look at from all sides.

The handbook is for everyone who uses HalfCube. You do not need any CAD experience. Every term is explained when it first appears.

The handbook shows you:

- how to install HalfCube, start it and keep it up to date,
- how to draw sketches and fix them with dimensions and constraints,
- how to make bodies from sketches and change, rename, delete, suppress and roll back the steps in the timeline,
- how to work with formulas instead of fixed numbers in value fields,
- how to move the view and select parts,
- how to change settings,
- how to save and open files and recover them after a crash,
- what you can do when something does not work.

## 1.2 How the handbook is organised

The chapters follow your work: start first, then sketch, then build bodies, and at the end settings, files and help.

| Chapter | Contents |
|---|---|
| 1 About this handbook | Who it is for and how to read it |
| 2 Getting started | Your first part in five short steps |
| 3 The main window | The parts of the window and their names |
| 4 Creating and drawing sketches | All drawing tools, text, mirror and pattern, line type, snapping, selecting |
| 5 Fixing sketches: dimensions and constraints | Fixing a sketch so that nothing moves any more, and calculating in value fields |
| 6 Changing a sketch | Trim, extend, break, fillet, chamfers, blend curve, offset, move, scale, edit pattern |
| 7 Changing parameters | Making and changing named values, favourites, comments, CSV import and export, automatic calculation |
| 8 Sketches on body faces | Putting a sketch on a flat face of a body and projecting bodies into the sketch |
| 9 Bodies: functions, timeline, transparency | Making bodies (extrude, revolve, hole and more), construction geometry and coordinate systems, changing bodies (fillet, chamfer, shell, combine, split, move and more), importing files (see section 14.9), STL and OBJ files as mesh bodies, changing them later, editing the steps of the timeline, dividing a device into components, moving its parts in an animation and inserting parts from other project files that stay connected |
| 10 Moving and adjusting the view | Orbit, pan, zoom, previous view, opposite side, display, see-through, grid, ring menu |
| 11 Several and saved views | Up to four windows and views at a key press |
| 12 Selecting | Window, freehand, paint, filter |
| 13 Inspecting: measuring and analyses | Measure, section, find overlap, centre of mass, zebra, curvature, draft angle, minimum radius, isocurves, environment map, accessibility, mesh face groups |
| 14 Material, appearance, bill of materials and export | Assign materials, appearances and patterns, manage materials, mass, bill of materials, export as a table |
| 15 Drawings | A sheet with views and dimensions from the part, save as a file and print |
| 16 Settings | All settings with their choices and defaults |
| 17 Graphics quality | Quality levels and their single options |
| 18 Installing and uninstalling | The setup from the first page to the last |
| 19 Updates and “What’s new” | Keeping HalfCube up to date |
| 20 Files: saving, opening, recovering | Project files and backups |
| 21 When something goes wrong | Understanding messages, common questions, reporting a bug |
| 22 Licence and bundled components | Which licence HalfCube is under |
| 23 Appendix: keyboard shortcuts | All keys at a glance |

**Where to start:**

- You do not have HalfCube yet? Start with chapter 18.
- You want to get going at once? Start with chapter 2. It takes you to your first body in a few minutes.
- You are looking for the name of an area of the window? Open chapter 3.
- You are looking for a specific function? Chapters 4 to 17 are ordered by task.

**How the texts are written:**

- **Bold** stands for a label exactly as it appears in the program. Example: Click **Sketch**.
- Keys are written like this: “Ctrl + Z”. The plus sign means: hold down the first key, then press the second one. A single key, for example E, you press on its own.
- Every numbered line is one single step. Do the steps in order.
- Names of folders and files are written in `typewriter type`.
- A line with **Note**, **Tip** or **Warning** highlights something you should watch for.
- Every picture has a number and a caption. The text says “see Figure …”. Orange frames and numbers in a picture point to what the text explains.
- The pictures show the colour theme **Precision** in its light version. Your program looks different if you choose another colour theme (see section 16.2).
- The English handbook shows the program in English. You set the language in the settings (see section 16.4). The manual exists in German and in English. If you choose another language, the English one opens.

## 1.3 An early version: the handbook describes only what this version can do

HalfCube is still in an early stage. Features are missing, the file format may still change, and updates come often. In this version HalfCube runs on Windows.

The handbook describes only what HalfCube can do in the version you are using now. It does not explain functions you cannot find.

Some buttons in the toolbar are grey. Greyed-out buttons cannot be used in this version.

You can see what your version can do at any time in the program. Open the window **What can HalfCube do?** (see section 3.6). It lists all functions and settings of this version.

If something is missing or wrong, see section 21.6 for how to report it.

# 2 Getting started

In this chapter you build your first part: a plate 60 mm long, 40 mm wide and 10 mm thick. It takes about five minutes. The later chapters explain every function you meet here in more detail.

## 2.1 Starting HalfCube and the welcome screen

**Starting HalfCube:**

1. Open the Windows Start menu. Start **HalfCube**. If you created a shortcut on the desktop during the installation, you can double-click that instead.
2. Wait a moment. The loading screen with the logo appears first. During this time HalfCube starts its **engine**. This is the calculation program in the background: it solves your sketches and calculates the bodies. After a restart of the PC or an update this can take up to a minute, because Windows often checks the program files first. The loading screen tells you so, and then it goes on by itself.
3. Then the welcome screen opens.

At the very first start, HalfCube takes the language and the choice between light and dark from the setup (see section 18.1). You can change both later in the settings (see chapter 16).

**The welcome screen** has three pages. On the left you see which page you are on (see Figure 1<!--abb:start-willkommen-->). At the bottom left is the checkbox **Don’t show this at the next start**. It is not ticked at first.

| Page | What it shows |
|---|---|
| 1 **This is HalfCube** | At the top the motto “Sketch first, then build.” In the middle a picture of a PC case that was built in HalfCube: on the left of the slanted line as the 3D view shows it, on the right fully rendered. Below it the note on the early stage. |
| 2 **What this version can do** | Six cards, one for each area of functions, with a short description. A click on a card opens the window **What can HalfCube do?** (see section 3.6). The link **Show all features** opens it on all areas. |
| 3 **Let’s go** | The question **How do you want to start?** and three cards: **New project**, **Open or import** and **Short tour**. |

![The welcome screen, page 1](bilder/start-willkommen.png)

**Next** and **Back** change the page. On page 1 the button **Skip** stands in place of **Back**. On page 3 the button **Later** stands in place of **Next**. Both close the welcome screen for this start. So do the cross at the top right and the Esc key.

The card **Short tour** closes the welcome screen and opens the introduction in six steps (see section 3.9).

If you tick **Don’t show this at the next start**, the welcome screen no longer appears at the following starts. In this version there is no menu entry that brings it back.

**For this chapter:** On page 3, click **New project**. The welcome screen closes. You see the main window with an empty document. Its name at the top is **Untitled**. Chapter 3 explains the parts of the window.

## 2.2 Creating a sketch (choosing a plane)

A sketch always lies on a **plane**. This is an invisible flat surface in space that you draw on, like on a sheet of paper. HalfCube comes with three planes:

- **Top (XY)**: the horizontal plane, like a table top,
- **Front (XZ)**: the vertical plane that faces you,
- **Right (YZ)**: the vertical plane seen from the side.

All three meet at the **origin**, the zero point of space. You find them in the browser on the left under **Origin**.

**Creating a sketch on the plane “Top”:**

1. In the toolbar, click **Sketch**.
2. At the top of the view, the line **Choose a plane or a flat face for the sketch** appears.
3. Click the plane **Top (XY)**. You can click it in the view or in the browser in the row **Top (XY)** under **Origin**.
4. Wait a moment. The view turns until you look straight at the plane.

Sketch mode is now on. You recognise it by these signs:

- The toolbar shows the tab **Sketch** with the drawing tools.
- At the top left of the view there is a badge: **Sketch being edited**, the name **Sketch1** and the plane.
- On the right of the view is the **sketch palette**. It shows the state of the sketch.
- The status bar at the bottom says **Sketch1 is being edited**.

With the Esc key you cancel the choice of the plane before you click one. A detailed description is in section 4.1 (see also Figure 12<!--abb:skizze-ebene-waehlen-->).

## 2.3 Drawing and dimensioning a rectangle

You draw a rectangle of 60 mm × 40 mm. You put one corner on the origin. Then the rectangle sits at a fixed place.

**Drawing the rectangle:**

1. Press the R key. You can also click **Rectangle** in the group **Create**. The mouse pointer becomes a small square with a cross.
2. Click the origin. The pointer snaps to it by itself.
3. Move the pointer to the upper right. The rectangle grows with it. It grows in the direction where the pointer is.
4. Type **60**. A field **Width** takes the number.
5. Press the Tab key. Now the field **Height** takes your input.
6. Type **40**.
7. Press Enter.

HalfCube draws the rectangle and creates a **dimension** for each of the two typed values. A dimension is a fixed number, for example the length of a side. The numbers 60 and 40 now stand at the sides. HalfCube also creates **constraints**. A constraint is a rule between parts of the sketch, for example “this side is horizontal”. The four sides are horizontal or vertical.

The rectangle tool then switches itself off.

> [!TIP]
> If you mistyped, press Esc or click with the right mouse button. Both cancel what is not yet confirmed. If the rectangle is already there, “Ctrl + Z” takes it back.

**Checking whether the sketch is fixed:** Look at the sketch palette. It shows the state of the sketch.

- A sketch is **under-defined** when something can still move. Every way something can still move is called a **degree of freedom**. A rectangle whose corner lies on the origin and that you only pulled open with the mouse still has two degrees of freedom: the width and the height. The palette then shows **Under-defined** and the number of degrees of freedom.
- A sketch is **fully defined** when nothing can move any more.

In your rectangle, the corner, the width and the height are fixed. The palette shows **Fully defined** (see Figure 2<!--abb:start-skizze-bemasst-->). The sketch is ready to extrude.

![The finished rectangle with dimensions: the sketch is fully defined](bilder/start-skizze-bemasst.png)

> [!TIP]
> If you drew the rectangle with only two clicks, you set the dimensions later with the tool **Dimension** (key D): click a side, click next to it into empty space, type the number and press Enter. Chapter 5 describes this.

**Finishing the sketch:** The next section does this for you. You can also finish the sketch yourself: click **Finish sketch**. The button is in the sketch palette and on the right of the toolbar.

## 2.4 Creating the body: extruding

**Extruding** means: you pull a closed area of the sketch up into height. This makes a **body**. A closed area that a sketch encloses is called an **area** or **profile**. Your rectangle is such an area.

**Pulling the rectangle up into a body:**

1. Press the E key. This finishes the sketch and starts **Extrude**.
2. The view turns back into a spatial view so that you can see how high the body becomes. You see a preview of the body.
3. To the right of the browser, the dialog **Extrude** opens.

The dialog has these rows:

- **Profile**: the chosen area, here **Area 1 · Sketch1**.
- **Direction**: **One side** or **Symmetric**. The button **Reverse direction** belongs to it.
- **Distance**: the height in millimetres. The value is 10 and is selected.
- **Result**: **New body** or **Join**.
- At the bottom the buttons **Cancel** and **OK**.

**Checking distance and result:**

1. Leave **Direction** on **One side**.
2. The **Distance** is already 10 mm and is selected (see Figure 3<!--abb:start-extrudieren-dialog-->). If you want another height, just type the number. It replaces the 10 at once.
3. Leave **Result** on **New body**. The extruded part becomes a body of its own.
4. Click **OK** or press Enter.

![Extrude: the distance is already selected, you only type the number](bilder/start-extrudieren-dialog.png)

With **Cancel**, with the red cross on the dialog or with the Esc key you close the dialog without changing anything.

**The result:**

- In the browser, the entry **Body1** appears under **Bodies**.
- In the timeline at the bottom, the two steps **Sketch1** and **Extrude1** appear. The timeline remembers every step so that you can change it later (see section 9.10).
- HalfCube has hidden the sketch that was used. The eye on **Sketch1** in the browser shows it again (see section 4.3 and section 9.7).

## 2.5 Looking at the part and saving it, where to go from here

**Looking at the part:**

- Drag with the middle mouse button to pan the view.
- Hold Shift and drag with the middle mouse button to orbit the view. If you release it almost straight, it turns exactly straight.
- Turn the mouse wheel to zoom.
- In the axis navigator at the top right of the view, click a coloured disc to align the view: from the top, from the front or from the right.
- Click the button **Start view** to the left of the axis navigator to show the whole part spatially again.
- Click **Opposite side**, the button directly below it, to see the part from the other side (see section 10.5).

This applies to the input device **Mouse**. For a touchpad you change the navigation. Chapter 10 explains everything about this.

**Saving the part:**

1. Press “Ctrl + S”. You can also click **Save** in the menu **File**.
2. In the Windows window, choose a folder and a name.
3. Save. HalfCube creates a file with the extension `.hcube`.

The name then appears at the top in the tab of the document. As long as the tab shows a dot, there are changes that are in no file. Everything about saving, opening and recovering is in chapter 20.

**Where to go from here:**

| You want to … | Then read … |
|---|---|
| draw more shapes and practise drawing with snapping | Chapter 4 |
| fix your sketches with dimensions and constraints | Chapter 5 |
| keep sketching on a face of the body | Chapter 8 |
| join bodies, change the thickness, make a part transparent | Chapter 9 |
| get better control of the view | Chapters 10 to 12 |
| save and recover files | Chapter 20 |

# 3 The main window

This chapter shows you the main window of HalfCube. You learn the names of its areas. The later chapters then use these names.

## 3.1 The window at a glance

The main window has seven areas (see Figure 4<!--abb:fenster-ueberblick-->).

![The main window and its seven areas](bilder/fenster-ueberblick.png)

| No. | Area | What you do there |
|---|---|---|
| 1 | **Title bar** | Manage files, take steps back, open the settings and information (see section 3.2). |
| 2 | **Toolbar** | Sketch, create bodies and inspect them (see section 3.3). |
| 3 | **Browser** | See all parts of the document as a list, select them and show or hide them (see section 3.4). |
| 4 | **View** | See the part in 3D and sketch and select on it. |
| 5 | **View bar** | Move and adjust the view. It sits at the bottom centre of the view (see chapter 10). |
| 6 | **Timeline** | See every step you have made (see section 9.10). |
| 7 | **Status bar** | See what is selected and in which state the program is (see section 3.5). |

Two small displays lie over the picture in the **view**:

- At the top left there is a **badge**. Without an open sketch it names the active **component**. A component is a container for sketches and bodies that belong together, usually one part. A new document has exactly one. It is called **Part**, and the badge says **Single part, no other components**. Once you have made others, the badge shows the path to the active component and the button **To the assembly** (see section 9.52). With an open sketch the badge shows **Sketch being edited**, the name of the sketch and its plane. In a narrow view, for example with four views or in a narrow window, the badge wraps onto two or more lines. Its text always stays complete and is never shortened.
- At the top right is the **axis navigator**. With it you align the view (see section 10.5).

The dialog **Extrude** appears at the top left of the view. The windows **Settings**, **About HalfCube** and **What can HalfCube do?** open over the main window. While they are open you cannot use the window behind them.

HalfCube has two ways of working:

- **Body:** You are not in a sketch. The toolbar shows the tab **Body**.
- **Sketch:** You are drawing in a sketch. The toolbar also shows the tab **Sketch** with the drawing tools, and the sketch palette appears in the view.

## 3.2 The title bar: file, undo and redo, settings, info

The title bar is the narrow bar at the very top of the window. From left to right you find:

| Element | What it does |
|---|---|
| Logo and name **HalfCube** | Shows which program is running. |
| Menu **File** | **New** (“Ctrl + N”), **Open…** (“Ctrl + O”), **Save** (“Ctrl + S”) and **Save as…** (“Ctrl + Shift + S”). Everything about it is in section 20.2. |
| Tab of the document | Shows the name of the document, for example **Bracket.hcube**, or **Untitled** as long as it has no file. A dot behind the name means: there are changes that are in no file (see section 20.3). |
| **Undo** | Takes the last step back. Key: “Ctrl + Z”. |
| **Redo** | Does a step again that you took back. Key: “Ctrl + Y” or “Ctrl + Shift + Z”. |
| Book (**Manual**) | Opens the manual to the right of the view, at the place that fits what you are doing now. Key: “F1” (see section 3.9). |
| Question mark (**Show hints**) | Shows small cards for the most important places of the view (see section 3.9). |
| “i” (**About HalfCube**) | Opens the window **About HalfCube** (see section 3.7). A dot or ring on the “i” reports something about updates (see section 19.2). |
| Gear (**Settings**) | Opens the settings (see chapter 16). |

**Undo** and **Redo** are grey when there is nothing to take back or to do again. Two cases are special:

- With an open sketch, **Undo** reaches back only as far as the steps you made in this sketch. At the start of the sketch the button shows the hint **Finish the sketch to undo further.**
- As long as the dialog **Extrude** is open, you cannot take anything back. Confirm the extrusion with **OK** or cancel it.

You find the settings of the program only in the window **Settings**. The only exception is the unit of the document in the browser (see section 3.4). The buttons of the view bar only switch the open window (see chapter 10).

## 3.3 The toolbar with its tabs

The toolbar lies below the title bar. At the top it has tabs, and below them the tools. The tools are ordered in **groups**. The name of each group is below it.

The tabs change by themselves; you do not click them:

- Without an open sketch, the bar shows the tab **Body**.
- When you open a sketch, the tab **Sketch** becomes active. The tab **Body** is then grey. A hint on the tab says **Finish the sketch first.**
- When you finish the sketch, the bar switches back to **Body**.
- In the **Animation** workspace the bar shows the tab **Move** (see section 9.56).
- In the **Render** workspace it shows the tab **Picture** (see section 9.62).
- In the **Drawing** workspace it shows the tab **Sheet** (see chapter 15). In Design the button **Drawing** stands at the far right of the tab row.

At the far left of the bar is the **workspace** button. With it you switch between **Design**, **Animation** (see section 9.56), **Render** (see section 9.62) and **Drawing** (see chapter 15).

**Tab “Body”:**

| Group | Button | What it does |
|---|---|---|
| **Assembly** | **New component** | Makes a component (see section 9.52). |
| | **Connect** | Puts two parts together at one point each (see section 9.53). |
| **Create** | **Sketch** | Starts a new sketch: you choose a plane or a flat face (see section 4.1). |
| | **Extrude** (key E) | Pulls a sketch area or a flat body face up into height (see section 9.1). |
| | **Revolve** | Turns sketch areas about an axis (see section 9.17). |
| | **Hole** | Cuts holes into a body (see section 9.18). |
| | In the group menu | **Sweep**, **Loft**, **Box**, **Cylinder**, **Sphere**, **Torus**, **Coil**, **Pipe**, **Pattern**, **Mirror**, **Rib**, **Web**, **Emboss**, **Thread** and **Thicken** (see section 9.14). |
| **Modify** | **Press/Pull**, **Fillet**, **Chamfer**, **Shell** | Change a body (see section 9.32). |
| | In the group menu | **Draft**, **Scale**, **Combine**, **Offset face**, **Replace face**, **Split face**, **Split body**, **Split silhouette**, **Move/Copy**, **Align**, **Remove**, **Delete** and **Recompute all** (see section 9.32). |
| | **Change parameters** | Is in the group menu (small arrow under the name of the group). Opens the window for the parameters (see chapter 7). |
| **Construct** | **Offset plane** | Creates an auxiliary plane at a distance. The group menu holds the other planes, the axes, the points, the **3D curve** and the **Coordinate system** (see section 9.30). |
| **Inspect** | **Measure** | Reads lengths, distances, angles, areas and volumes (see section 13.5). |
| | **Analysis** | Opens a menu with twelve analyses, ordered under **Faces**, **Bodies** and **Curves** (see chapter 13). |

**Tab “Sketch”:**

| Group | Button | What it does |
|---|---|---|
| **Create** | **Line** (key L), **Rectangle** (key R), **Circle** (key C) and, in the group menu, all further drawing tools | Drawing (see chapter 4 and section 4.14). |
| **Modify** | **Fillet**, **Trim**, **Offset** and, in the group menu, all further tools | Changes the sketch (see chapter 6). The menu also holds **Change parameters** (see chapter 7). |
| **Dimension** | **Dimension** (key D) | Sets fixed numbers or formulas for lengths, diameters, distances and angles (see chapter 5). |
| **Constraints** | eight small buttons: **Coincident**, **Horizontal**, **Vertical**, **Fix**, **Tangent**, **Parallel**, **Perpendicular**, **Equal**, and in the group menu six more tools and **Add constraints automatically** | Fix rules between parts of the sketch (see section 5.5). |
| On the right | **Finish sketch** | Finishes the sketch. |

Point at a button with the mouse to read its name, its key and a short hint.

Greyed-out buttons cannot be used at the moment. The hint on the button names the reason.

**How many buttons a group shows:** A group shows at most four large buttons. The group **Constraints** shows eight small buttons in two rows. If a group has more tools, the others are in a **group menu**. The group **Constraints** has such a menu too (see section 5.5). The name of the group under the buttons then carries a small arrow. Click it to open the menu and choose the tool. In the tab **Sketch** the group **Create** has that many tools: it shows the buttons **Line**, **Rectangle** and **Circle** and carries the arrow. Section 4.14 describes its menu. In the tab **Body** the groups **Create** and **Modify** have such a menu (see sections 9.14 and 9.32).

**In a narrow window** there is sometimes not enough room for all buttons. Some of them are then in the group menu, **Connect** from the group **Assembly** first. When you make the window wider, they are back in the bar. While a tool from a group menu is running, the name of the group is highlighted.

Some buttons are grey only for a while. **Sketch** is grey as long as the engine is not ready or a function is open, for example the dialog **Extrude**. The hint then says “Confirm or cancel the open function first.” **Extrude** is grey as long as there is no finished sketch with a closed area and no body with a flat face. The hint on the button names the reason.

### Repeat last action (Space bar)

**Your goal:** You want to start the same command again without clicking its button again.

1. Start a command of the toolbar, for example **Extrude**. You can click the button or press its key.
2. Finish the command.
3. Press the **Space bar**.
4. HalfCube starts the same command again, as if you had clicked the button once more. It starts fresh. Values from the last time do not apply. The status bar briefly says “Repeated: Extrude” (see Figure 5<!--abb:fenster-wiederholt-->).

![After the space bar the status bar says “Repeated: Extrude”](bilder/fenster-wiederholt.png)

**What HalfCube remembers:** Only the name of the command you started last, not what you entered. There is no list and no recording. The memory holds as long as HalfCube runs. It is not in the file. HalfCube remembers two commands separately:

| Where you are | What the Space bar repeats |
|---|---|
| In the tab **Body**, no sketch open | The command of this tab you started last: **Sketch** or a function of the groups **Create**, **Modify** and **Construct**, for example **Extrude**. **Delete**, **Recompute all** and **Change parameters** are excluded. The key **E** counts as starting **Extrude**. A double-click on a step to change it does not count. |
| In an open sketch | The tool of the sketch you chose last: a drawing tool, a tool of the group **Modify**, **Dimension** or a tool of the group **Constraints**. Selecting does not count. **Change parameters** only opens a window and does not count either. |

A repeated **Extrude** reads the selection of the moment, exactly like the button (see section 9.1). In a sketch the Space bar never starts a command of the tab **Body**, and in the tab **Body** it never starts a sketch tool.

**When the Space bar does nothing:**

- A command is still running or a menu is open. A command runs, for example, while the dialog **Extrude** is open or while you choose a sketch plane. In a sketch a tool also runs when it is in the middle of an input: the first point is set, a value is being typed or a dimension field is open.
- You have not started any command yet.
- The last command is grey, for example **Extrude** because there is no closed area.
- The tool is on already, for example **Line**, which is still waiting for its first point.
- You hold the Space bar down. Only the first press counts. Together with Ctrl, Alt or Shift it is not a repeat.

**Where the focus must be:** The **focus** is the element that gets the keyboard right now. The Space bar repeats only when the focus is on the page or in the 3D view, for example after a click into the view. In a field, a menu, a row of the browser, a dialog and on a button the Space bar keeps its usual meaning: typing a space, choosing an entry, opening a row, pressing a button.

After a mouse click on a tool of the toolbar the button does not keep the focus. The Space bar then repeats the command and does not press the same button again. You still reach the buttons with Tab. If a button has the focus, the Space bar presses it.

**What is not repeated:** **Analysis** (the button only opens a menu), undo and redo, file commands, commands for the view and the camera, selecting, deleting, renaming, editing the timeline and the settings.

## 3.4 The browser

The **browser** is the list to the left of the view. You can put it at another place or let it float freely (see section 3.8). It shows all parts of your document as a tree: rows that can be expanded and collapsed. Figure 6<!--abb:fenster-browser--> shows it with all its areas.

![The browser with origin, sketches, bodies, analyses, views and document settings](bilder/fenster-browser.png)

The numbers in the picture mean: 1 the eye, 2 the arrow for expanding and collapsing, 3 the document settings.

**The rows from top to bottom:**

| Row | Meaning |
|---|---|
| **Document settings** | Settings that apply to this document only. In this version it holds three rows: **Units** sets the unit in which HalfCube shows lengths (see section 20.4). **Mass unit** sets the unit for masses (see section 14.6). **Projection** sets how the views of a drawing lie (see section 15.12). Collapsed, the row shows both units as abbreviations. |
| **Part** | The top component (see section 3.1). Everything below it belongs to it. Further components stand below it, each with its own sketches and bodies (see section 9.52). |
| **Origin** | The planes **Top (XY)**, **Front (XZ)** and **Right (YZ)** and the axes **X axis**, **Y axis** and **Z axis**. At the start the row is collapsed. It has an eye (see section 10.11). |
| **Sketches** | All sketches of the document, for example **Sketch1**. The row appears as soon as there is a sketch. Every sketch has an eye. |
| **Construction** | Your auxiliary planes, axes, points and coordinate systems (see section 9.30). The row appears as soon as there is one. It has an eye, and so has every row below it. A coordinate system can be unfolded and shows its seven parts. |
| **3D curves** | Your 3D curves (see “Creating a 3D curve” in section 9.30). The row appears as soon as there is one. It has an eye, and so has every row below it. |
| **Bodies** | All bodies, for example **Body1**. The row appears as soon as there is a body. If a step has taken a body out of the result, its row stays. It is paler and carries the addition **used up by …** (a tool body of **Combine**) or **removed by …** (a body that **Remove** took off). See sections 9.39 and 9.47. If a body has an appearance, a small colour dot stands before its name (see section 14.6). Every body has an eye that shows and hides it (see section 9.13). |
| **Views** | Your saved views (see section 11.2). |
| **Animations** | Your animations (see section 9.59). In Design the row appears as soon as there is one. |
| **Drawings** | Your drawing sheets with their views (see section 15.14). |
| **Analyses** | Your analyses, for example zebra (see section 13.1). Below the browser are the properties of the selected analysis. |
| **Selection sets** | Your named groups of things that you select again with one click (see **Selection sets** below). The row is at the end of the browser. |

**Working with the browser:**

- **Expand and collapse:** Click the arrow in front of a row. You can also double-click a row that has sub-rows.
- **Select:** Click a row. Its name then appears in the status bar after **Selection**. If you click a row of the **Construction**, HalfCube also highlights the plane, axis, point or coordinate system in the view. The button **Zoom to selection** in the view bar then zooms to the selected sketch, the selected body or the **Part**.
- **Show and hide:** Click the **eye** of a row. The eye sits on **Origin**, on every plane and axis, on every sketch, on every body, on **Construction** and each of its rows, and on every analysis. With the V key you switch the eye of the selected row.
- **Open:** A double-click on a sketch opens it for editing (see section 4.2). A double-click on a body opens the extrusion that made it (see section 9.8). If the body is marked red, it opens the step that failed (see section 9.9).
- **Menu of a row:** A right-click on a sketch opens **Choose sketch plane again** (see section 8.5) and below it the entries for editing the step: **Rename**, **Suppress**, **Roll back before this step**, **Marker to the end** and **Delete** (see section 9.11). A right-click on a row of the **Construction** or on a **3D curve** opens the same entries for editing. A right-click on a body opens **Transparency** (see section 9.13) and below it **Rename**, **Suppress the step that makes it** and **Delete**. If the body is marked red, **Show error** stands above these entries (see section 9.12). A right-click on a component, **Part** included, opens its own menu (see section 9.52).
- **Rename and delete:** Press **F2** to rename the selected sketch, the selected body, the construction plane or another row of the **Construction**. Press **Delete** to delete it (see section 9.11).
- **Use as a reference:** When a tool is asking for a plane, an axis or a point, you can click the row instead of the view: an origin plane or a row of the **Construction**.
- **With the keyboard:** Arrow up and down move you through the rows. Arrow right expands a row, arrow left collapses it. Enter selects the row.

**Isolate:** The button **Isolate** shows one thing only and hides everything else, for example to work on a body that is buried behind others.

- The button (a frame around a dot) sits in front of the eye of a sketch, a body and the component. It appears as soon as the pointer is over the row or the row is selected.
- A click hides all other bodies, sketches and construction geometry in the view. The origin and the grid stay. Under the heading **Browser** a bar **Isolated: name** appears with the button **End**. The rows of the hidden things are paler in the browser. The status bar says how many bodies are hidden.
- **The eyes stay as they are.** Isolating changes no eye and nothing in the document. A body whose eye is off but that you isolate appears all the same. Its eye keeps saying **off**. After the end the eyes decide again.
- **Ending:** Click **End** in the bar, click the filled button of the isolated row, or press Esc. Esc works in this order: first it closes what is open (menu, input field, dialog), then it ends the isolation, and only the next press clears the selection.
- Isolating belongs to the window, not to the document: it is not saved, it is no step for Ctrl + Z, and it ends when you open another document or the isolated thing no longer exists. A body you make after the isolation started is visible.
- Isolating never depends on a distance or a threshold. It shows exactly what you chose.

**Selection sets:** A selection set is a named group of things that you want to select or isolate again and again, for example all mounting holes. It belongs to the document and is saved with it.

- **Make one:** Select bodies, components, faces, edges, corners or sketches in the view (or a row in the browser). Click the **plus** at **Selection sets**. A new row shows the name **Selection set 1** for you to overwrite. Enter makes the set, Esc cancels. If nothing is selected the plus is grey, and its hint says why. Origin planes and construction geometry cannot be kept in a set. The status bar says so when some of them were selected.
- **Select:** A click on a set selects its things in the view. The number after the name says how many things the set has. A sketch is always kept in a set as a whole.
- **Missing things:** If a thing of the set no longer exists, for example because you deleted the body, a warning sign with **3/4** stands at the row and the hint names the number. The set selects what there still is and stays as it is until you replace or delete it.
- **Replace:** Select other things and click the symbol **Replace** (two arrows in a circle) in the row or **Replace with selection…** in the menu. After a question they replace the content. The name stays. Ctrl + Z brings the old content back.
- **Rename:** Double-click the row or press F2. The input is checked with every character. A name has 1 to 80 characters.
- **Delete:** The trash symbol in the row or the Delete key. The question has the focus on **Cancel** and says that the things stay in the model. Only the set is deleted. Ctrl + Z brings it back.
- **Menu:** A right-click on a set opens **Select**, **Isolate**, **Hide** (hides the whole bodies and components of the set with their eyes), **Select all equal parts** (not possible yet while no part is inserted more than once), **Replace with selection…**, **Rename** and **Delete…**.
- A document holds up to 100 sets.

A red mark behind a row means: the step behind it has failed. Point at it with the mouse to read the reason (see section 9.12). A crossed-out circle at a sketch means: the step is suppressed. An arrow back to a bar means: it lies behind the rollback marker. Section 9.11 explains both. Bodies that a suppressed or rolled-back step makes are not listed in the browser.

## 3.5 The status bar

The status bar is the narrow line at the very bottom. From left to right it shows:

| Display | Meaning |
|---|---|
| **Ready** | The program is waiting for you. With an open sketch or an open step it says for example **Sketch1 is being edited**. |
| **View: …** | Which view is active at the moment, for example **View: Orthographic**. With several views the number follows, for example “2 of 4”, and for coupled views the word “coupled” (see chapter 11). |
| **Selection: …** or **Nothing selected** | What you have selected. |
| highlighted text | Appears only when the selection differs from its start state: for example **Selectable: …**, **Select through** or the size of the brush (see chapter 12). |
| **… broken references** | Appears only when at least one step has a lost or ambiguous reference, for example “1 broken reference” or “2 broken references”. A click on it opens the list of all broken references (see section 9.9). |
| **… problems in the timeline** | Appears only when a step has failed or has a warning. For one step it says “1 problem in the timeline”. A click on it opens a message with the reasons (see section 21.1). |
| Message | Confirms an action or says why something did not work. It stays for a few seconds, for example after saving a view on a key or “Repeated: Extrude” after the Space bar (see section 3.3). More below the table. |
| **… parts have a new state**, **… not found** | Only appears for parts from files whose file has changed or is missing. A click shows the list or the properties (see section 9.61). |
| **Turntable** or **Video** with a bar | Appears in the other workspaces while a film is being rendered. A click leads to the film (see section 9.68). |
| **Unit mm** | The unit of the document (see section 20.4). |
| **Less protection** | Appears only when Windows could not start the geometry kernel in its isolated area. A click opens the window **About HalfCube** with the explanation (see section 3.7). |
| **HalfCube v…** | The version. The sign in brackets names the channel: (α) for Nightly, (β) for Beta. A release version has no sign (see section 19.4). |
| **Early access** | A click opens the window **About HalfCube**. |

Figure 7<!--abb:statusleiste-weniger-schutz--> shows the notice **Less protection** at the right end of the status bar.

![The notice “Less protection” at the right end of the status bar](bilder/statusleiste-weniger-schutz.png)

**How messages behave:**

- A message is always shown in full. If it is longer than the room on the left of the status bar, it wraps and lies over the view. The bar keeps its height, nothing moves.
- A confirmation disappears after a few seconds.
- A warning says that something did not work. It has the button **Copy** next to it. The button copies the whole text. Afterwards it shows **Copied** for a moment.
- A warning stays while the mouse pointer or the focus is on it. After that it disappears after a few seconds as usual.

## 3.6 “What can HalfCube do?”

The window **What can HalfCube do?** shows what your version can do. It is the overview of the functions and settings (see Figure 8<!--abb:fenster-funktionen-->).

![The “What can HalfCube do?” window](bilder/fenster-funktionen.png)

**How to open it:**

- On page 2 of the welcome screen, click one of the six cards. The window then opens on that area.
- On page 2, click **Show all features**.
- In the window **About HalfCube**, click the link **What can HalfCube do?** (see section 3.7).

**How to read it:**

- At the top is the version the overview refers to: **Pre-release: as of v… (α)**.
- On the left are the six **areas** with the number of their entries: **Sketch**, **Bodies**, **View & navigation**, **Interface & settings**, **Installation & updates** and **General**. Click an area to see its entries.
- On the right are the entries of the chosen area. Behind the name, if there is one, the key stands in a small box. Below it is an explanation. Entries with sub-points are indented.
- Every setting is listed there too, with its choices and its default value.

**Searching:** The search field **Search features** has the cursor when the window opens. Type a word. The hits are marked in the entries. Next to the search field is the number of hits, for example **3 matches**. On the left every area shows its number of hits. Areas without hits are grey. The button **Clear search** deletes the input.

At the bottom of the window is the link **Show all changes** (see section 19.9). You close the window with Esc or with the red cross at the top right.

## 3.7 “About HalfCube”

The window **About HalfCube** shows the version, the licence and the components of HalfCube. You open it with the “i” in the title bar or with **Early access** in the status bar. Figure 9<!--abb:fenster-ueber--> shows it.

![“About HalfCube”: version, licence and links](bilder/fenster-ueber.png)

**The dark strip on the left** shows the logo, the name, the **version**, the channel (**Nightly** or **Beta**, none for a release version), the mark **Early access** and at the bottom “© 2026 SushiFlux” with “Made with ♥”.

**On the right there are two tabs:**

**Tab “Info”:**

- **Updates:** The card for checking for updates (see section 19.3). Below it are three links. The link **What can HalfCube do?** opens the overview of functions (see section 3.6). The link **Show what’s new** opens the news (see section 19.9). The link **Update settings** opens the settings on the tab **Updates**.
- A note on the early stage: features are missing, the file format may still change, and updates come often.
- **Licence:** A summary of the licence (see chapter 22). The button **Show licence text** and the link **View NOTICE file** open the texts. The link **Source code on GitHub** opens the page with the source code in the web browser. Beside it, **Report a bug** opens the window for a bug report (see section 21.6).
- **Technical details:** The version of Electron and the version of the geometry kernel. The geometry kernel is the component that calculates the bodies. The line **Kernel isolation** says how strictly Windows keeps it away from your files (below). The button **Copy version** puts the version on the clipboard, with the isolation. A bug report contains both by itself (see section 21.6).

**When “The geometry kernel runs with less protection” appears:** The geometry kernel reads the files you open. So that a prepared file cannot reach your other files through a flaw in the kernel, HalfCube starts it on Windows in an isolated area (AppContainer). There it can neither read nor change your files, start programs nor reach the network. If that fails, HalfCube starts it with less protection and shows you: the notice **Less protection** in the status bar and a box with the explanation on the tab **Info**. With **Reduced: low integrity** the kernel cannot change your files, but it can read them. With **Reduced: memory limit only** it could read and change them. This only matters if a prepared file exploits a flaw in the kernel; you can keep working.

Figure 10<!--abb:fenster-ueber-weniger-schutz--> shows the box on the tab **Info**.

![“About HalfCube” with the box “The geometry kernel runs with less protection”](bilder/fenster-ueber-weniger-schutz.png)

What to do:

1. Until then, only open files from sources you trust.
2. Reinstall HalfCube and restart Windows.
3. If the notice stays, click **Report a bug** below it (see section 21.6).

**Tab “Licences”:** A list of all components that are inside HalfCube, with their licence. A click on a component shows its licence, copyright notice, source and the full licence text. With the search field **Search components** you find a component, and **All components** leads back to the list (see section 22.2).

You close the window with Esc, with the red cross at the top right or with a click next to the window.

## 3.8 Moving and docking panels

You can put the **browser** and the **sketch palette** at another place in the window. Both panels have a header at the top with a grip of six dots and their name. You take hold of them by this header. Figure 11<!--abb:fenster-bereiche-andocken--> shows what you see while you drag.

![The sketch palette dragged below the browser: symbols, preview with its size and the header at the pointer](bilder/fenster-bereiche-andocken.png)

The numbers in the picture mean: 1 the symbols that show where the panel can land, 2 the preview with the size the panel gets, 3 the header that moves along with the pointer.

**To move a panel:**

1. Press the left mouse button on the header of the panel.
2. Drag the mouse with the button held down. While you drag, nothing moves. The panel stays at its place and turns paler.
3. Release the button when the preview is where the panel should go.

**Where a panel can go:**

| Where you drag | What happens |
|---|---|
| To the left or right edge of the view | The panel gets a column of its own at this edge. This works at an edge that has no column yet. |
| Into the upper or lower quarter of another panel | The panel stands in the same column above or below the other one. Both share the height. |
| Into the middle or onto the header of another panel | Both lie on top of each other as **tabs**. A click on a tab shows that panel. |
| Anywhere else in the view | The panel floats freely over the view. An outline shows where it will lie. |

The symbols at the edge and in the middle of a panel show the same targets. You can also drag the panel straight onto a symbol. The symbol under the pointer lights up. Below the preview it says what happens when you release, for example **Dock below “Browser” · 280 × 334 px**. Esc cancels the drag. Then everything stays as it was.

**A floating panel:**

- Drag its header to move it. It always stays inside the window.
- Drag its right edge, its bottom edge or the corner at the bottom right to change its size.
- The button with the pin on the right of the header docks it at its last place again.
- A double-click on the header does the same. On a docked panel a double-click undocks it. It then floats at the place and in the size it last had while floating.

**A panel in its own window:** You can also drag the browser and the sketch palette out of the program window, for example onto a second monitor.

1. Drag the panel by its header past the edge of the program window.
2. At the edge you drag across, a line appears with the hint **Own window** and the size, for example **Own window · 300 × 420 px**.
3. Release the button. The panel opens in a small window of its own at the place where you released it.

Without a mouse this works through the menu **Dock at …** with the entry **Own window**. The window then opens where the panel last was in a window of its own.

The own window belongs to the program window: it has no button of its own in the taskbar, stays above the program window and closes with it. Theme, light or dark and language change in it at once. You move it and change its size like any other window.

To bring the panel back into the program window:

- Drag it by its header back over the program window. The same symbols and the same preview appear there as when you move it inside the window.
- Choose a place in the menu **Dock at …**. The menu opens in the own window, with Enter or a right-click on the header.
- Click the button with the pin or double-click the header.
- Close the window. The panel then stands at its last docked place again. The sketch palette that was never docked stands below the axis navigator again.

At the next start the window opens again at the same place, in the same size and on the same monitor. If that monitor is missing, it opens on the main monitor, entirely within the screen.

Shortcuts such as Ctrl + Z work only while the program window is active. Click once into the program window for them.

**The width of a column:** Between a column and the view there is a divider. Drag it to make the column wider or narrower. A column is between 220 and 480 pixels wide and never wider than a little under half the window. A double-click on the divider restores the width from the start.

**With the keyboard:**

- Go to the header of a panel with the Tab key and press Enter, Shift + F10 or the menu key. The menu **Dock at …** opens. A right-click on the header opens it too.
- Choose a place with the up and down arrows and press Enter. The place where the panel is now has a tick. Esc closes the menu without a change.
- On the divider of a column, the left and right arrows move the line by 8 pixels, with Shift held down by 32 pixels. Home makes the column as narrow as possible, End as wide as possible.

**The sketch palette** has a place of its own: at the start it stands in the view below the axis navigator. In the menu this place is called **Home place under the axis navigator**. The palette appears only while a sketch is open. This also holds when you have docked it: its column appears with the sketch and goes away when you finish the sketch. The next sketch shows the palette at the same place again. If it lies as a tab next to the browser, a new sketch shows its tab.

HalfCube remembers the arrangement and shows it again at the next start. You get back to the arrangement from the start with **Reset arrangement** in the settings (see section 16.7).

## 3.9 Help in the program

HalfCube carries this manual inside. You do not need to open it in another program, and it ships with every installation. There are four ways to get help in the program: the manual beside the view, the small help at a tool, the introduction on the first start and the hints for each view.

**The manual beside the view.** In the title bar, to the left of the question mark and the “i”, there is a book. A click on it or the key “F1” opens a **Manual** panel to the right of the view. The view gets narrower, nothing lies over your model, and you can keep working while you read.

- The manual opens at the section that fits your moment: with no sketch, at the window at a glance; in a sketch, at the tools of the sketch; with a tool or command running (for example Line, Rectangle, Extrude, Fillet), at its section; and with a window open (Settings, Parameters, Import, Export), at the section of that window.
- If you change the tool while the panel is open, it does not move on by itself: you may be reading. Press “F1” or the book once more, and the manual jumps to the section for the new moment. If you are already there, the same press closes the panel again.
- In the header of the panel, **Show contents** opens the table of contents with a field to search the titles of the sections. **Open in browser** shows the same place of the manual in your browser, for example for a second screen. The red button at the top right (X) closes the panel.
- You drag the width at the divider between the view and the panel. The arrow keys move it by 8 pixels, with the Shift key held by 32. A double-click restores the original width. HalfCube remembers the width, and after a reload the panel is still open.
- Without a mouse: the command search (key S) finds **Open manual**.
- References in the text such as “section 7.12”, “sections 7.3 and 7.4” or “chapter 9” are links in the panel and in the manual in the browser: a click jumps to that section.

**The small help at a tool.** Point at a tool of the toolbar with the mouse, or go to it with the Tab key, and wait a moment. A card appears under the tool with its name, its key, one or two sentences and the link **More in the manual**. The link opens the panel at the section of that tool. If you stay on the tool a little longer, a short clip unfolds under the text and shows the tool at work. There is only this one clip for each tool. If you point at the next tool right afterwards, its card appears faster. Esc closes the card. If your system is set to reduce motion, the clip does not play by itself: a button **Play clip** starts it.

The card only grows downwards, and nothing else in the window moves. A tool that cannot be used right now shows the small note why not instead of the card.

**Tools in the group menus and the button 3D print.** Every tool of the toolbar has a card, also the ones that stand only in the menu under the name of a group, for example **Box** in the menu of the group **Create** or **Blend curve** in the sketch (tab **Sketch**). The button **3D print** has one too. Point at an entry of an open menu, or go to it with the arrow keys: the card appears beside the menu, at the height of the entry. It covers neither the entry nor its neighbours, and the menu keeps working with the mouse and the keyboard as usual. Esc closes the menu and the card with one press. The link **More in the manual** opens the panel at the section of the tool and closes the menu. If the tool has a clip, it unfolds after the text; otherwise the card stays at the text and the link. An entry that cannot be used right now shows no card; the menu itself says why.

You switch both off in the settings (see section 16.14): the cards at the tools can be switched off completely, and you can switch off only the clips, so that the cards show text only. The manual itself is always reachable.

**The introduction.** On the first start a small window **Getting to know HalfCube** opens. In six steps it shows what HalfCube is and how to begin: creating a sketch, making a body, moving the view and finding help. At the bottom it says which step you are at (“Step 2 of 6”). **Next** and **Back** move through the steps, and so do the arrow keys. **Skip** or Esc closes the window. In the last step the button **Show hints** offers the hints for the view. They never start by themselves after you have seen the introduction. The introduction appears once. It never lies on top of the welcome window: it opens only when the welcome window is closed, and the button **Short tour** of the welcome window opens it at any time.

**The hints.** The hints show what the most important places of a window are for. The page is dimmed, and a sharp frame surrounds the place in question. Beside it there is a small card with a title and one or two sentences. The card shows which hint you are at (“3 of 6”); **Next** and **Back** move through the hints, and **Skip** or Esc ends them. The main window without a sketch has six hints, a sketch has seven. The last card has the button **Open manual**, which opens the manual at the matching place.

- The **question mark** in the title bar, to the right of the book, shows the hints of the view you are in once more at any time. The command search (key S) finds **Show hints**.
- A place that is not visible at the moment is skipped by the tour. The frame follows the place when you change the width of the window or of a column.
- The sketch has hints of its own. They appear by themselves on the first visit to a sketch, once.
- The introduction and the hints wait while a window (for example Settings, Import or “What's new”) or a running command needs the screen. The question mark is grey then, and its note says what it waits for.
- HalfCube remembers what you have seen. In the settings under **Help**, **Start again** starts the introduction and all hints from the beginning (see section 16.14).
- If your system is set to reduce motion, nothing moves by itself: the frame jumps from place to place, and the clip of the introduction starts with the button **Play clip**.

# 4 Creating and drawing sketches

A **sketch** is a flat drawing on a plane. You draw lines, rectangles, circles, arcs and further shapes in it, also text. Later you turn a closed area of the sketch into a body (see chapter 9). This chapter shows how to create a sketch, how to draw, and how to select, move and delete what you drew. How to fix a sketch with dimensions and constraints is in chapter 5. How to sketch on a face of a body is in chapter 8.

## 4.1 Creating a sketch

Every sketch lies on a **plane**. A plane is an infinitely thin, flat surface in space. HalfCube comes with three planes. They are in the browser under **Origin**:

| Plane | Position |
|---|---|
| **Top (XY)** | lies flat, you look at it from above |
| **Front (XZ)** | stands upright, you look at it from the front |
| **Right (YZ)** | stands upright, you look at it from the right |

To create a sketch:

1. In the tab **Body**, in the group **Create**, click **Sketch**.
2. A line appears over the view: “Choose a plane or a flat face for the sketch”. Next to it is the key Esc. The three planes are now drawn stronger (see Figure 12<!--abb:skizze-ebene-waehlen-->).
3. Point at a plane with the mouse pointer. A hint names it, for example “XY plane · Top”.
4. Click the plane in the view. You can also click the row of the plane in the browser, the row of a construction plane included.
5. The view turns to the plane. The tab **Sketch** appears, and the sketch palette opens on the right of the view (see section 5.6).

![Creating a sketch: choose a plane](bilder/skizze-ebene-waehlen.png)

The sketch is now empty and open. It gets a name like “Sketch1”. It appears as a step in the timeline and as a row in the browser under **Sketches**.

**To cancel:** Press Esc, right-click in the view or click **Sketch** again. No sketch is created then.

> [!TIP]
> It also works without the button. As long as the origin is visible, a click on one of the three planes in the view creates a sketch on that plane. If a body is in front of the plane, the click selects the body.

Instead of one of the three planes you can also choose the flat face of a body. Chapter 8 describes that. If a closed area of another sketch is already selected before you click **Sketch**, the new sketch starts on the plane of that sketch (see section 8.2). A **construction plane** and the planes of a **coordinate system** carry a sketch too (see section 9.30).

> [!NOTE]
> HalfCube calculates sketches in a part of the program of its own that runs in the background, the **engine**. When the engine is not ready, **Sketch** and the sketch tools are grey. A hint gives the reason: “The engine is not ready right now.” Wait a moment. Besides **Sketch** and **Extrude** the tab shows more buttons. Greyed-out buttons cannot be used in this version.

## 4.2 Finishing a sketch and opening it again later

You finish the sketch when you have drawn what you need. Two buttons do this:

- **Finish sketch** in the sketch palette on the right of the view,
- **Finish sketch** at the right end of the toolbar.

The sketch is then closed. The tab **Body** is back. The sketch stays in the document and in the timeline.

**To open it again later:** Double-click the sketch in the browser or in the timeline. You can keep drawing, change dimensions and add constraints.

While a sketch is open:

- The tab **Body** is grey. The hint reads “Finish the sketch first.”
- **Undo** (Ctrl + Z) only undoes steps of this sketch. At the very start of the sketch it stops. The hint reads “Finish the sketch to undo further.”
- The plane cannot be chosen again. Finish the sketch first (see section 8.5).

## 4.3 Showing and hiding a sketch

Every sketch in the browser has an **eye**. It hides the sketch in the view and shows it again. You can also select the row and press the key V.

Please note:

- A new sketch is visible.
- Hiding and showing is a step you can take back with Ctrl + Z. It is saved with the document.
- A hidden sketch does not offer its areas when you select (see section 12.4). In the command **Extrude** you can still choose its areas (see section 9.2).
- After an extrusion from sketch areas, HalfCube hides the sketch it used by itself (see section 9.7).

## 4.4 The tools of the sketch

While a sketch is open, the toolbar shows the tab **Sketch**. Figure 13<!--abb:skizze-werkzeugleiste--> shows it.

![The toolbar in the “Sketch” tab](bilder/skizze-werkzeugleiste.png)

It has four groups and, on the right, the button **Finish sketch**. The numbers in the figure belong to this table:

| No. | Group | Content |
|---|---|---|
| 1 | **Create** | **Line**, **Rectangle**, **Circle** and the group menu with all further drawing tools (see section 4.14) |
| 2 | **Modify** | **Fillet**, **Trim**, **Offset** and, in the group menu, all further tools (see chapter 6) |
| 3 | **Dimension** | **Dimension** |
| 4 | **Con&shy;straints** | eight buttons in two rows of four: **Coincident**, **Horizontal**, **Vertical**, **Fix**, **Tangent**, **Parallel**, **Perpendicular**, **Equal**, and in the group menu all further tools (see section 5.5) |
| 5 | **Finish sketch** | the button on the far right: finishes the sketch (see section 4.2) |

Twelve tools have a key. Point at a button to see its name and key, for example “Line (L)”.

| Tool | Key | What for |
|---|---|---|
| **Line** | L | Drawing lines (section 4.6) |
| **Rectangle** | R | Drawing rectangles (section 4.7) |
| **Circle** | C | Drawing circles (section 4.8) |
| **Dimension** | D | Fixing lengths, diameters, distances and angles (section 5.2) |
| **Arc by 3 points** | A | Drawing an arc through three points |
| **Polygon inside (in a circle)** | P | Drawing a regular polygon |
| **Fit point spline** | B | Drawing a spline through points |
| **Trim** | T | Cutting lines back to the next crossing |
| **Offset** | O | Copying a contour at a distance |
| **Mirror** | M | Mirroring shapes at a line |
| **Fillet** | F | Rounding a corner |
| **Project** | J | Projecting edges of bodies into the sketch |

The keys work while a sketch is open and you are not typing into a field. The tools of the group **Constraints** have no key (section 5.5).

**How you work with the tools:**

- One click on the button switches the tool on. A second click on the same button switches it off. Esc also switches it off.
- **Line**, **Dimension** and the constraints stay on until you switch them off.
- All other drawing tools, **Rectangle** and **Circle** included, draw one element. Then HalfCube goes back to selecting (see section 4.13).
- A line at the top left of the view names the next step, for example “Line: place the start point.”
- In a sketch the left mouse button belongs to the tools. How you orbit, pan and zoom the view is in chapter 10.

There is no button for selecting: when no tool is switched on, you select (section 4.13).

**Repeating the last tool:** Press the **Space bar** to switch on again the tool of the sketch that you chose last. This helps most with the tools that go back to selecting after one finished element. HalfCube remembers every drawing tool, every tool of the group **Modify**, **Dimension** and every tool of the group **Constraints**. It does not remember selecting. The Space bar does nothing while a tool is in the middle of an input or is on already. It works only when the focus is on the page or in the 3D view, for example after a click into the view. In a field it stays a space. The status bar briefly says “Repeated: Rectangle”. All rules are in section 3.3.

## 4.5 How you draw

The drawing tools work in the same way. This section describes it with the line, the rectangle and the circle. The further tools (sections 4.14 to 4.27) follow it and say where they differ. You need the mouse and, if you want it exact, the keyboard.

1. Switch the tool on, with the button or the key.
2. Click the start point. This is the first point of the shape.
3. Move the pointer. A preview of the shape follows it. It is called the **rubber band** here. The values of the shape already stand in fields at the preview and change with the pointer.
4. Click the end point. The shape is done.

Instead of clicking twice you can also drag: press the left mouse button at the start point, drag and release at the end point. This counts when you moved the pointer at least 6 pixels (screen dots).

### Typing dimensions directly

You do not have to hit the size with the mouse. Type it:

1. Set the start point.
2. Type a digit. A comma, a point, a plus or a minus also starts the input. A formula starts with `=` (see section 5.10). The first field is already selected. Your input replaces its value.
3. Press **Tab** to change to the next field. Type the next value there.
4. Press **Enter**. HalfCube creates the shape with your values.
5. **Esc** discards the input. The shape stays in progress.

**Click instead of Enter:** You can also click in the view while values are typed. The click works like Enter at the place you click. HalfCube creates the shape with your typed values. A value you did not type follows the click. If you type only the length of a line, for example, the place you click decides the angle. If a field holds wrong text, HalfCube does not accept the click, just as with Enter. If you cleared the text you typed, it is a plain click.

Figure 14<!--abb:skizze-zeichnen-eingabe--> shows a line with “40” typed.

![Typing length and angle while drawing](bilder/skizze-zeichnen-eingabe.png)

Each tool has its fields:

| Tool | Fields |
|---|---|
| **Line** | **Length**, **Angle** |
| **Rectangle** | **Width**, **Height** |
| **Circle** | **Diameter** |

A field you typed into keeps its value. The other fields keep following the pointer. So you can, for example, type only the width of a rectangle and set the height with the mouse.

What you type becomes a **dimension** of the shape (see chapter 5). **A dimension is made only from a value you typed.** If you only show the value with the mouse, HalfCube fixes shape and size but makes no dimension. The exception is the circle (see section 4.8). How that looks for each tool is in the following sections.

**Units:** A length without a unit is in the unit of the document. At the start that is mm (see section 20.4). You can write a unit after the number, for example “4 cm” or “1.5 in”. Allowed are mm, cm, m and in (also as ") as well as ft (also as '). You write an angle with °, deg or rad, for example “30°”. Both comma and point count as decimal mark.

**Formulas:** Instead of a number you may type a formula, for example “d0 / 2” or “2 * 15 mm”. The dimension then follows the formula. How formulas are built is in section 5.10.

**Error texts:** If a value does not fit, a red text appears under the field. It says what is wrong, for example: *“abc” is not a number. Examples: 40, 12.5 mm, 4 cm, 30°.* Enter and a click do nothing until the value is right. Lengths of lines, sides and diameters must be greater than 0.

You set how the fields look in the settings: **Input fields** in the tab **Sketch** (see section 16.11). At the start the value sits on a dimension line.

## 4.6 Line

<!--clip:line-->

With the line you draw a **chain**: a row of segments.

1. Switch **Line** on (key L).
2. Click the start point.
3. Click the end point. The first segment is done.
4. The next segment starts at once at the end of the last one. Click the next end point. Carry on like this.
5. Press **Esc** to end the chain. The segment you just started is dropped. All finished segments stay.

The chain also ends by itself when you end with a click on an existing point or on the origin. This is how you close a shape. The tool stays on, and you can start the next chain at once.

**Special directions:** If the free end is close to a special direction, it snaps there. A small sign at the line shows which one is meant. With the click the line gets the matching constraint. Drawing the line and the constraint are **one** step for Undo. HalfCube checks the directions in this order, and the first that fits applies:

1. **Horizontal** or **vertical** through the start point. The line gets **Horizontal** or **Vertical**.
2. **Tangent:** The line starts at the end of an arc, elliptical arc, open spline or conic and runs on in its direction. It gets **Tangent**.
3. **Perpendicular** to another line. It gets **Perpendicular**.
4. **Parallel** to another line. It gets **Parallel**.

Which lines count? First the line that ends where the new one starts, in a chain of lines the segment before. Second the **reference line**: the line your pointer was over last, as long as the tool is on.

The end snaps when it is at most 7 pixels from the direction. This distance is always the same, even when you zoom in or out. Nothing snaps if you type a length or an angle, or if the end lies on an existing point or a curve. If the constraint cannot be made, the line stays without it and no message appears.

**Typing length and angle:** With the fields **Length** and **Angle** you fix the segment exactly.

- The angle counts from the horizontal axis to the right, counter-clockwise.
- If you type 0° or 180°, the line becomes horizontal. If you type 90° or 270°, it becomes vertical. For any other angle HalfCube adds an angle dimension.
- If you type a length, HalfCube adds a length dimension.
- If you type only one of the two, the other follows the pointer.

**Snapping at the start:** If the line starts on the origin, on an existing point or on a curve, it is bound to it. A small sign shows this before the click (see section 4.9).

**Tangent arc from the chain:** Instead of the next segment you can drag out an arc that joins without a kink.

1. Draw a segment or an arc. The chain stands at its end point.
2. Press the left mouse button on this end point and drag away. The preview shows the arc.
3. Let go of the mouse button where the arc should end.

The arc leaves the last line or arc tangentially. The constraint **Tangent** is made. The chain goes on from its end. A simple click on the end point does nothing. If the arc ends on an existing point, the chain ends. You get the same with the tool **Tangent arc** (see section 4.18).

## 4.7 Rectangle

<!--clip:rectangle-->

A rectangle consists of four lines. HalfCube creates them with one tool and makes two of them horizontal and two vertical.

1. Switch **Rectangle** on (key R).
2. Click one corner.
3. Click the opposite corner. Or type **Width** and **Height** (see section 4.5).

When you type, the pointer decides in which direction the rectangle grows from the first corner: to the left or right, up or down.

HalfCube creates:

- four lines,
- two constraints **Horizontal** and two constraints **Vertical**, so that it stays a rectangle,
- a dimension for the width and one for the height, if you typed them. The rectangle and the dimensions are one step for **Undo**.

If a corner lies on the origin, the rectangle is bound to it. Together with width and height it is then fully defined (see section 5.1). A turned rectangle and a rectangle from the centre you draw with other tools (see section 4.16).

After the rectangle HalfCube goes back to selecting.

## 4.8 Circle

<!--clip:circle-->

1. Switch **Circle** on (key C).
2. Click the centre.
3. Drag out the size and click. Or type the **Diameter** (see section 4.5).

The **diameter** is the width of the circle through the centre. When you drag it out, it is twice the distance between the centre and the pointer.

HalfCube adds a dimension for the diameter to every circle at once, with the sign Ø in front of the number. This also holds if you only dragged the circle out with the mouse. You can change it later (see section 5.2). Then only its position is free.

If the centre lies on the origin or on an existing point, the circle is bound to it. After the circle HalfCube goes back to selecting. Circles by 2 or 3 points and circles by tangents you draw with other tools (see section 4.17).

## 4.9 Snapping

While you draw, the pointer jumps to fitting places. This is called **snapping**. It helps you hit exactly. A new point snaps in this order:

1. to an **existing point** (end point of a line, corner, centre of a circle) or to the **origin**. The new point is then the same point, the constraint is called **Coincident**.
2. to a **snap point** of a curve (see section 4.10).
3. to a **curve**: a line, a circle, an arc, an ellipse, a spline or a conic. The point then lies on the curve, the constraint is called **Point on curve**.

A line also snaps to horizontal and vertical (see section 4.6).

Before the click, a small sign shows what HalfCube will hold. When it snaps, the pointer sits exactly on the target point (see section 4.11).

Two things matter:

- **Nothing snaps to the grid.** The grid is only an aid for looking (see section 10.9).
- The distance from which a point snaps is always the same number of pixels. It does not depend on the zoom.

## 4.10 Snap points on curves

A **snap point** is a place on a curve that HalfCube can snap to without a point lying there yet. The snap points are always there, you do not have to switch anything on:

| Curve | Snap points |
|---|---|
| Line | at 25 %, 50 % and 75 % of the length |
| Circle | the four quarter points: far right, top, left and bottom in the sketch (at 0°, 90°, 180° and 270°) |
| Arc | at 25 %, 50 % and 75 % of the arc length |
| Ellipse | the four ends of the two axes |

Splines, conics and text have no snap points. Besides the elements of the sketch you find arcs also as edges of the face when you sketch on a body (see chapter 8).

This is how the snap points show:

1. Switch on a drawing tool, for example **Line**. Every drawing tool snaps to snap points.
2. Move the pointer close to a curve, up to about 24 pixels.
3. Exactly this curve shows its snap points as small dots. Other curves show nothing.
4. If the pointer is close enough to a snap point, it gets larger. A click takes the larger dot (see Figure 15<!--abb:skizze-fangpunkte-->).

![Snap points: the larger dot is the one a click takes](bilder/skizze-fangpunkte.png)

A click on a snap point has this effect:

- On a **line**, a **circle**, an **arc** of the sketch and an **ellipse** the new point is bound to the curve (constraint **Point on curve**). It stays on the curve when you change things later.
- On a curve that is an edge of the face, the same holds as long as HalfCube takes it as a fixed curve (line, circle, arc, ellipse, elliptical arc, spline). Only on a rational spline and on an ellipse that is nearly a circle does the point only take the position. It is then not bound.

**Priority:** An existing point and the origin come first. Near them HalfCube shows no snap points. A snap point that lies so close to a point that you could never hit it is not shown.

### The imagined sharp corner of a rounding

Where a **rounding** has taken a corner away (an arc that runs tangent into two other curves, for example on a rectangle with rounded corners), HalfCube offers the **imagined sharp corner** as a snap point: the crossing of the two neighbouring curves when you think of them as extended. It is always there too, you do not have to switch anything on. The two ends of the rounding are ordinary points of the sketch.

1. Switch on a drawing tool, for example **Line**, and move the pointer to the place where the corner would be, to within about 24 pixels. A small dot appears there.
2. If the pointer is close enough, the dot gets larger and two thin dashed lines run from the ends of the rounding to the corner. A click takes the larger dot.
3. The click makes a new point there and ties it to both neighbouring curves with **Point on curve**. It stays where the two extended sides cross, even if you change the radius of the rounding later. A dimension from this point to the origin is kept. The click, with everything that starts there, is a single undo step.

In addition:

- If a point lies at the corner already, you snap to it and no second point is made. A **chamfer** always keeps its corner point, a rounding only when a dimension or a constraint hangs on the corner.
- The neighbours can be lines and arcs of the sketch, and when you sketch on a body also the lines and arcs of the face. The new point is then tied to a projected arc as well. Projected ellipses and splines are not neighbours.
- If the neighbours are parallel (for example at the cap of a slot), there is no corner and no snap point.
- Hidden construction geometry does not count (see section 5.6, “Switching the display”): a hidden rounding or neighbouring curve offers no corner. The fixed distance in pixels applies here as well.

## 4.11 The pointer while drawing

As long as a drawing tool is on, another pointer replaces the mouse pointer over the sketch:

- a small **square** with a **fine cross** in the middle,
- at its lower right a small symbol of the chosen tool, for example of a line, a rectangle or a circle.

The mouse pointer itself is not visible then. When the point snaps, the centre of the square sits exactly on the target point. The pointer shows no coordinates.

The normal mouse pointer stays:

- when selecting,
- with the tool **Dimension** and the constraints,
- over the sketch palette, the axis navigator and the bars,
- while you orbit, pan or zoom the view (see chapter 10).

## 4.12 Cancelling with Esc and right-click

You can cancel nearly everything you have not confirmed yet. You have two ways: the key **Esc** and the **right mouse button**.

Both cancel what was opened last first. This goes step by step:

| What is open | What Esc or right-click does |
|---|---|
| A dimension value you are changing | The old value stays. A dimension that was just placed keeps its measured value. |
| An input of length, angle, width, height or diameter | The input is discarded. The shape stays in progress. |
| A shape that was started: a line after the first click, a rectangle, a circle, an arc or the shape of another drawing tool | The shape is dropped. The points already placed are lost. |
| A spline in progress | All points are dropped. Until the spline is finished, nothing is in the sketch. |
| The dialog **Insert text** | The text is dropped. The tool **Text** stays on. |
| With **Mirror** and the patterns: a choice you are still clicking | The choice is dropped. A finished choice stays (see sections 4.26 and 4.27). |
| With **Dimension** and the constraints: elements already picked | The last pick is dropped. The picks before it stay. |
| With the tools of the group **Modify**: chosen corners, the curve you clicked, the base point, typed values or the opened pattern | Everything not confirmed yet is dropped. A finished selection stays, and you can set a new base point. A choice you are still clicking is dropped. With **Trim**, **Extend** and **Break** there is nothing to take back (see section 6.1). |

The difference between the two ways:

- **Right-click** only cancels. The tool stays on, and the selection stays. If nothing is open, nothing happens. This is for the **short** click. If you hold the right button for longer than a third of a second, the ring menu opens and nothing is cancelled (see section 10.12).
- **Esc** also cancels. If nothing is open any more, it switches the tool off. If you press Esc once more, the selection is cleared.

> [!NOTE]
> With a chain of lines, the first Esc or right-click already ends the chain. The tool **Line** stays on. Only a second Esc switches it off.

## 4.13 Selecting, moving, deleting

When no tool is on, you select. This is the basic state of the sketch. You get there with Esc.

**Selecting:**

- A click selects a **point**, a **line**, a **circle**, an **arc**, an **ellipse**, a **spline**, a **conic**, a **text**, the **value of a dimension** or the **symbol of a constraint**. The symbols can be used only while selecting (see section 5.5). What you selected is highlighted.
- With **Shift** you add an element to the selection or take it out.
- A click on empty space clears the selection.

**Moving:**

1. Press the left mouse button on a point or on a curve. With a circle you take hold of its edge.
2. Drag. The sketch calculates along: what is bound to the moved part follows.
3. Release the mouse button. Moving is one step for **Undo**.

More notes:

- A line takes both end points along. A circle moves its centre. An arc, an ellipse, a conic and a text take along all the points they are made of. You move and turn a text this way, you cannot stretch it. If you drag only one point of a fit point spline, the other points stay where they are.
- **Esc** while dragging restores the old state.
- A point that is **fully defined** cannot be moved (see section 5.1). The hint reads “This point is fully defined and cannot be moved.”
- The edges that a body face brings into the sketch are fixed (see section 8.3).
- If a change cannot be calculated, the message “Cannot move” appears and the sketch is back as it was (see section 5.8).
- If you want to move, turn or copy the selection exactly, use **Move / Copy** (see section 6.9).

**Deleting:** Select the element and press **Delete** (or Backspace). HalfCube also deletes what hangs on it:

- If you delete a line, its dimensions and constraints go. Its end points go if no other line and no circle uses them.
- If you delete a point, the lines, circles and other curves that hang on it go. An exception are the points of a spline (see section 4.22).
- If you delete one side of a rectangle, the other three sides stay. To delete the whole rectangle, select all four sides with Shift.
- If you delete a point of an arc, an ellipse, a conic or a text, the whole curve goes. With a spline a point in the middle falls out of the spline, and the spline goes on over the points left (see section 4.22).
- What happens when you delete a copy of **Mirror** or of a pattern is in sections 4.26 and 4.27.

With Ctrl + Z you get deleted things back.

## 4.14 All drawing tools at a glance

**Your goal:** You are looking for a drawing tool that has no button of its own.

**Line**, **Rectangle** and **Circle** each have a button in the group **Create**. All other tools are in the **group menu** of this group (see section 3.3).

**How to open the group menu:**

1. Under the buttons of the group **Create**, find the group name. To the right of the name there is a small arrow (see Figure 16<!--abb:skizze-erstellen-menue-->).
2. Click the group name. The menu opens.
3. Click the tool. The menu closes and the tool is on.

![The group menu “Create” with all drawing tools](bilder/skizze-erstellen-menue.png)

The menu orders the tools in **families**. Tools that belong together stand one below the other. A thin line separates the families within a column. Where a new column begins, there is no line. Related tools stand in one block: ellipse, splines and conic, and likewise point and text.

| Family | Tools in the menu | Section |
|---|---|---|
| Line | **Centre line**, **Line from the centre** | 4.15 |
| Rectangle | **Rectangle by 3 points**, **Rectangle from the centre** | 4.16 |
| Circle | **Circle by 2 points**, **Circle by 3 points**, **Circle by 2 tangents**, **Circle by 3 tangents** | 4.17 |
| Arc | **Arc by 3 points**, **Arc by centre point**, **Tangent arc** | 4.18 |
| Polygon | **Polygon outside (around a circle)**, **Polygon inside (in a circle)**, **Polygon on an edge** | 4.19 |
| Slot | **Slot by centres**, **Slot by overall length**, **Slot from the centre**, **Arc slot by 3 points**, **Arc slot by centre point** | 4.20 |
| Curves | **Ellipse**, **Fit point spline**, **Control point spline**, **Conic** | 4.21 to 4.23 |
| Marks | **Point**, **Text** | 4.24 and 4.25 |
| Mirror and pattern | **Mirror**, **Rectangular pattern**, **Circular pattern** | 4.26 and 4.27 |
| Project | **Project**, **Intersect** | 8.7 |

**How many columns the menu has.** If the window is high enough, the whole menu stands in one column. If it is lower, HalfCube spreads the families over several columns, as few as needed. A family is never split between two columns. The order stays: first column from top to bottom, then the next. If the size of the window changes, the menu closes. Open it again then.

**With the keyboard.** In the open menu:

- **Up arrow** and **Down arrow** go from entry to entry. **Home** and **End** jump to the first and to the last.
- **Left arrow** and **Right arrow** change to the neighbouring column, to the entry that is nearest in height. HalfCube skips entries that do not work right now.
- **Enter** chooses the tool.
- **Esc** closes the menu and does nothing else. **Tab** closes the menu too.

While the menu is open, the Space bar does not work as “Repeat last action”.

**When a tool does not work.** If a tool cannot be used right now, its entry is grey. A second, small line under the name then gives the reason. If a tool works, there is no second line.

**This holds for all these tools:**

- Each tool draws one element. Then HalfCube goes back to selecting. The Space bar switches the tool on again (see section 4.4).
- You type values, change the field with **Tab** and accept with **Enter**, as in section 4.5. **Esc** and the right-click cancel (see section 4.12).
- **A dimension is made only from a value you typed.** A value that the mouse decides fixes shape and size, but makes no dimension. The exception is the circle of section 4.8: it always gets a dimension for the diameter.
- The tools snap like the line (see sections 4.9 and 4.10).
- If the sketch refuses the new element, HalfCube shows a message. Its title names what you wanted to draw, for example “Ellipse not applied”, “Slot not applied” or “Cannot mirror”. Below it stands the reason (see section 5.8). The sketch stays unchanged.
- In the timeline each element is a step inside the sketch, with a name such as “Arc 1” (see section 9.10).

## 4.15 Centre line and line from the centre

**Centre line.** A centre line is a segment drawn dash-dot. It bounds no area (see section 4.28). You need it, for example, as an axis to mirror at (see section 4.26).

1. In the group menu **Create**, choose the **Centre line**.
2. Click the start point.
3. Click the end point. Or type **Length** and **Angle** (see section 4.5).

A line with the line type **Centre line** is made. As with the line, dimensions come only from typed values (see section 4.6): a typed length gives a length dimension. A typed angle of 0° or 180° makes the line horizontal, 90° or 270° vertical, any other angle gives an angle dimension. The tool draws no chain. After the centre line HalfCube goes back to selecting.

**Line from the centre.** Here you place the middle of the line first. The other end then lies opposite.

1. Choose **Line from the centre**.
2. Click the centre of the line.
3. Click one end. The other end lies opposite, mirrored at the centre. Or type **Length** (the length of the whole line) and **Angle**.

A line and the constraint **Midpoint** are made: the centre stays in the middle of the line, even if you drag an end later. A dimension is made only for typed values, as with the line.

## 4.16 Rectangle by 3 points and rectangle from the centre

**Rectangle by 3 points.** This rectangle may lie turned. You set the first edge and then the width.

1. Choose **Rectangle by 3 points**.
2. Click the start of the first edge.
3. Click the end of the first edge. Or type the **Length** and press Enter. The end then lies that far from the start, in the direction of the pointer.
4. Point to the side of the edge on which the rectangle should lie and click. Or type the **Width** and press Enter.

Figure 17<!--abb:skizze-rechteck-3-punkte--> shows the example.

![Rectangle by 3 points: the first edge is set (1, length), the width (2) follows the pointer](bilder/skizze-rechteck-3-punkte.png)

Four lines and the constraints **Parallel** (for both pairs of sides) and **Perpendicular** are made. The sides stay parallel and at right angles. Position, turn, length and width stay free until you fix them. A dimension for the first edge and one for the width are made only if you typed the values. If you type both values, one Enter is enough: the rectangle is made at once, on the side of the edge where the pointer stands.

**Rectangle from the centre.** Here you place the centre first.

1. Choose **Rectangle from the centre**.
2. Click the centre.
3. Click a corner. The opposite corner lies mirrored at the centre. Or type **Width** and **Height** (the size of the whole rectangle).

Four lines (two horizontal, two vertical) and a **construction line** from corner to corner are made. The centre hangs on it with the constraint **Midpoint**. The rectangle therefore stays centred on the middle when you change its size. The dimensions for width and height are made only for typed values.

## 4.17 Circles: by 2 points, by 3 points, by tangents

The circle of section 4.8 goes by its centre. Four more tools fix the circle in other ways.

**Circle by 2 points.** You place the two ends of a diameter.

1. Choose **Circle by 2 points**.
2. Click the first point of the diameter.
3. Click the second point. Or type the **Diameter**. The second point then lies that far from the first, in the direction of the pointer.

The circle, its centre and the constraints **Point on curve** (the first point lies on the circle) and **Symmetric** (the second point lies opposite, mirrored at the centre) are made. **A dimension for the diameter is made only if you typed the diameter.** Both points stay points of the sketch. If they are fixed already, for example two corners of a dimensioned rectangle, the circle is fixed too. Another dimension would then be superfluous.

**Circle by 3 points.**

1. Choose **Circle by 3 points**.
2. Click the first, the second and the third point. The three points must not lie on one line.

The circle and, for each of the three points, the constraint **Point on curve** are made. No dimension is made: three fixed points fix the circle. If the three points lie on one line, HalfCube refuses the circle. The message “Circle not applied” says: “This change is not possible: The three points lie on one line, so no circle passes through them.”

**Circle by 2 tangents.** The circle touches two curves, and you give the radius.

1. Choose **Circle by 2 tangents**.
2. Click the first line, circle or arc. Click near the place where the new circle should touch.
3. Click the second curve.
4. Set the radius with the mouse and click. The circle in the preview follows the pointer: its radius is the mean distance of the pointer from the two curves. Or type the **Radius** and press Enter.

The circle and, for each of the two curves, the constraint **Tangent** are made. Of all circles that fit, HalfCube takes the one whose touch points are nearest to the places you clicked. **A dimension for the radius is made only from a typed radius.**

**Circle by 3 tangents.**

1. Choose **Circle by 3 tangents**.
2. Click three lines, circles or arcs one after the other. The circle that touches all three appears before the third click.

The circle and, for each of the three curves, the constraint **Tangent** are made. No dimension is made.

With both tangent tools a click counts only on a line, a circle or an arc of the sketch. You pick each curve only once. If your click hits no curve, the hint line at the top left says: “There is no line, circle or arc there. Click one.” If you pick a curve a second time, it says: “That curve is already chosen. Click another one.” In both cases the tool stays on and the sketch does not change.

If no circle touches the chosen curves, HalfCube refuses (“Circle not applied”). With three tangents the reason is: “No circle touches these three curves.” With two tangents: “No circle with this radius touches these curves. Choose another radius.”

## 4.18 Arcs and tangent arc

<!--clip:arc3p-->

An **arc** is a piece of a circle. HalfCube stores it with three points: centre, start and end. It runs from the start counter-clockwise to the end. If you draw it clockwise, HalfCube swaps start and end for you.

**Arc by 3 points.**

1. Choose **Arc by 3 points**.
2. Click the start point.
3. Click the end point.
4. Click a point on the arc. The three points must not lie on one line. If they do, the last click does not count.

The arc is made. No dimension is made.

**Arc by centre point.**

1. Choose **Arc by centre point**.
2. Click the centre.
3. Click the start point. Its distance from the centre is the radius. Or type the **Arc radius** and press Enter. The start point then lies that far from the centre, in the direction of the pointer.
4. Move the pointer around the centre. The arc follows you, in both directions and also past half a circle. Click the end point. Or type the **Angle** and press Enter. The arc then runs in the direction in which you moved the pointer.

The arc is made. A dimension for the radius is made only if you typed the arc radius. A typed angle fixes the length of the arc, but gives no dimension.

**Tangent arc.** The arc starts at the end of a line or an arc and goes on in the same direction, without a kink.

1. Choose **Tangent arc**.
2. Click the end point of a line or an arc. A click anywhere else does not count. The hint at the top left says where to click.
3. Click the end of the arc. Or type the **Arc radius** and press Enter. The end then lies on the circle with this radius, in the direction of the pointer.

The arc and the constraint **Tangent** to the line or arc it starts at are made. A dimension for the radius is made only from a typed radius. You can also draw a tangent arc in the middle of a chain (see section 4.6).

## 4.19 Polygons

A **polygon** is a many-sided shape with sides of equal length, for example a hexagon. Three tools fix it in different ways. You type the **number of sides** as a whole number from 3 to 100. At the start it is 6 sides (see section 4.29).

**Polygon outside** and **polygon inside.** You place the centre and drag out the size.

1. Choose **Polygon outside (around a circle)** or **Polygon inside (in a circle)**.
2. Click the centre.
3. Drag out the size and click. The pointer also decides how the polygon is turned. Or type the **Sides**, press Tab, type the **Diameter** and press Enter. The first field, the number of sides, is already selected. The fields carry no label: the first shows the number of sides, the second the diameter (see Figure 18<!--abb:skizze-polygon-innen-->).

![Polygon inside: 6 sides (1) and diameter 44 mm (2); dashed, the auxiliary circle through the corners](bilder/skizze-polygon-innen.png)

With the **polygon inside** the corners lie on a circle. The first corner lies where you point. If it lies on an existing point or on a curve, it is bound to it and fixes the size. With the **polygon outside** the sides touch a circle. The pointer points to the middle of a side.

The sides as lines, the corners and two **construction circles** with the polygon outside, one with the polygon inside, are made (see section 4.28). One construction circle goes through all corners; with the polygon outside the second one touches the sides. The constraint **Polygon** keeps it regular: all corners lie on the construction circle and all sides are equally long. It has only one symbol and can be removed with one Delete (see section 5.5). With the polygon outside **Tangent** comes in for the touch. A **diameter dimension** of the circle you dragged out is made only if you typed the diameter and the first corner does not hang on an existing point already.

**Polygon on an edge.** You set one side, and the polygon lies to the left of it.

1. Choose **Polygon on an edge**.
2. Click the first corner.
3. Click the second corner. The polygon lies to the left of the direction from the first to the second point. Or type the **Sides**, Tab, the **Length** of the edge and Enter.

The sides, the corners, a construction circle through the corners and the same constraint **Polygon** as with the polygon inside are made. A **dimension for the length** of the first edge is made only if you typed the length.

If the polygon has a dimension for its size, three degrees of freedom are left: the position (2) and the turn (1).

## 4.20 Slots

A **slot** has two round ends and two straight sides, like a race track. Five tools fix it. They differ in the clicks that find the ends. **The last click always sets the width.** Point to the edge the slot should have and click. Or type the **Width** and press Enter.

| Tool | Your clicks |
|---|---|
| **Slot by centres** | centre of the first end arc, centre of the second end arc, width |
| **Slot by overall length** | one outer end point, the other outer end point, width |
| **Slot from the centre** | centre of the slot, one outer end point (the other end lies opposite, mirrored), width |
| **Arc slot by 3 points** | centre of the first end arc, centre of the second end arc, a point on the arc between them, width. The three points must not lie on one line. |
| **Arc slot by centre point** | centre the slot runs around; centre of the first end arc (its distance is the radius); centre of the second end arc (move the pointer around the centre); width |

![Slot by centres: both centres are set, the width (1) follows the pointer; dash-dot, the centre line](bilder/skizze-langloch.png)

The preview shows the slot during the clicks, with the centre line between the centres of the ends dash-dot (see Figure 19<!--abb:skizze-langloch-->).

The **straight slot** consists of two arcs as ends and two lines as sides. The constraints hold it together: **Tangent** four times where sides and ends meet, and **Equal** for the two ends. A **centre line** lies between the two centres of the ends (see section 4.28). With the slot from the centre, an existing point on which you place the centre stays in the middle (constraint **Midpoint**).

The **arc slot** consists of four arcs: outer, inner and two round ends. The ends are bound tangentially to the sides.

A **dimension for the width** is made only if you typed the width. It is a diameter dimension of one end arc. If the width is too large for the slot, the last click does not count. With the arc slot the width must be smaller than twice the radius of the arc through the centres of the ends.

## 4.21 Ellipse

An **ellipse** is an oval shape with a long and a short axis. HalfCube stores it with three points: centre, end of the long axis (**major axis**) and end of the short axis (**minor axis**). The **radii** are the half lengths of the axes.

1. Choose **Ellipse**.
2. Click the centre.
3. Click the end of the first axis. Or type **Radius 1** and press Enter. The pointer decides the direction of the axis.
4. Set the radius of the second axis with the mouse and click. Or type **Radius 2** and press Enter.

If the second radius is larger than the first, the major axis turns: the first axis is then the short one. The radii are never equal. If the pointer stays near the first radius, HalfCube keeps a small gap. If you type two equal radii, HalfCube refuses the ellipse. The message “Ellipse not applied” says: “This change is not possible: The major and the minor radius must differ: equal radii make a circle, which you draw with the circle tool.” For equal radii there is the circle.

Figure 20<!--abb:skizze-ellipse--> shows the example.

![Ellipse: the first radius is typed (1, 26 mm), the second (2) follows the pointer](bilder/skizze-ellipse.png)

The ellipse is made. A typed radius becomes the dimension of the radius it ends up as: **Major radius** or **Minor radius**. Without a typed value no dimension is made. The four ends of the axes are snap points (see section 4.10).

## 4.22 Splines

A **spline** is a smooth, free curve. HalfCube knows two kinds.

**Fit point spline.** The curve runs through each point you place.

1. Choose **Fit point spline**.
2. Click the first point.
3. Click the further points one after the other. The curve follows the pointer.
4. End the spline: double-click the last point, or press **Enter**.

You need at least two points. A point that the spline uses already, and the place of the last point, cannot be placed again. **Esc** or the right-click throws all points away. Until the spline is finished, nothing is in the sketch.

Figure 21<!--abb:skizze-spline-punkte--> shows the example.

![Fit point spline: four points are set, the fifth follows the pointer. The hint at the upper left says how the spline ends](bilder/skizze-spline-punkte.png)

A curve is made, with your points as points of the sketch. The ends run out without bending. No dimension is made. If you drag one of the points, the other points of the spline stay where they are, and the curve follows the dragged point.

**Control point spline.** The points pull the curve towards them, but it does not pass through them. The curve starts at the first and ends at the last point.

1. Choose **Control point spline**.
2. Click the first control point.
3. Click the further control points one after the other. A dashed line joins them and shows how they pull.
4. End the spline with a double-click on the last point or with **Enter**.

You need at least three points. The curve has degree 3, with only three points degree 2. Here too **Esc** or the right-click discards the spline. If you drag a control point, the curve changes shape.

**Deleting points.** If you delete a point in the middle of a spline, the spline goes on over the points left. It then needs two points, a control point spline three. If you delete the first or the last point, the whole spline goes. A closed spline has no first and no last point: after each deletion it goes on closed over the points left, as long as three are left.

**Closed spline.** You can close both kinds to a curve without start and end. It is smooth everywhere, at the first point too, and it bounds an area you can extrude like a circle.

1. Place at least three points.
2. Point at the first point. The pointer snaps to it, and the preview shows the closed curve. The hint says: “Click to close the spline”.
3. Click. The spline is finished.

A double-click and **Enter** always finish a spline open.

Figure 22<!--abb:skizze-spline-geschlossen--> shows step 2: the 1 in the picture is the first point. The frame is around the hint.

![Closed spline: the pointer stands on the first point (1), the hint at the top says that a click closes the spline](bilder/skizze-spline-geschlossen.png)

**Closing or opening later.** Without a tool, select exactly one spline. Under the hint line the button **Close spline** or **Open spline** appears.

- **Close spline:** The curve runs on smoothly from the last point to the first. If both lie at the same place already, they become one point. If a **Tangent** or **Curvature** constraint held an end, it goes, and the hint line says so.
- **Open spline:** The piece from the last to the first point goes.
- Mirror images and the copies of a pattern change with it.
- The button is missing for a spline with fewer than three points and for a cut piece of a control point spline. It is also missing for the copy made by an offset and for a released projection.

Figure 23<!--abb:skizze-spline-oeffnen--> shows the button for a closed spline. The frame is around the button.

![The button “Open spline” under the hint line when a closed spline is selected](bilder/skizze-spline-oeffnen.png)

No curve can join a closed spline tangentially, because it has no ends.

## 4.23 Conic

A **conic** is a curve of the kind you get when a plane cuts a cone. Depending on its **fullness** it is a piece of an ellipse, a parabola or a hyperbola. You fix start, end and apex. The **apex** is the point where the tangents of the start and the end meet. The curve leaves the start towards the apex and arrives at the end from its direction.

1. Choose **Conic**.
2. Click the start point.
3. Click the end point.
4. Click the apex. It must not lie on the line from start to end. Otherwise the click does not count.
5. Move the pointer. The curve shows how full it becomes. Click a point it should pass through.

In the picture (see Figure 24<!--abb:skizze-kegelschnitt-->) the numbers give the meaning of the points: 1 start, 2 end, 3 apex. They are not the numbers of the steps above.

![Conic: start (1), end (2) and apex (3) are set; the curve passes through the pointer](bilder/skizze-kegelschnitt.png)

The point you click is carried onto the line from the middle of the connection start–end to the apex. Halfway gives a **parabola**. Nearer the connection the curve is a piece of an ellipse, nearer the apex a piece of a hyperbola. The fullness lies between 0.01 and 0.99, for the parabola it is 0.5. After drawing it is a fixed value of the curve.

The curve with its three points is made. No dimension is made.

## 4.24 Point

A single **point** is an element of its own. You need it, for example, as a target for dimensions and constraints.

1. Choose **Point**.
2. Click where the point goes.

The point snaps like every new point (see section 4.9): on the origin it is joined to it (**Coincident**), on a curve it is bound to it (**Point on curve**). A click on a point that exists already does not place a new one. No dimension is made.

## 4.25 Text

With the tool **Text** you place a line of text in the sketch. The letters become outlines made of closed curves. Later you can extrude them like any other area (see section 5.9).

1. Choose **Text**.
2. Click the start of the **baseline**. That is the line the letters stand on. If the text should stand turned, press the mouse button at this place, drag in the direction of the text and let go. Near the horizontal or vertical the direction snaps.
3. The dialog **Insert text** opens (see Figure 25<!--abb:skizze-text-dialog-->). Type the **Text**. The letters appear at once as outlines in the sketch.
4. Choose the **Font**, the **Font weight** and the **Text height** if you want to change them.
5. Press Enter or click **OK**.

![The dialog “Insert text”; the letters already stand as outlines in the sketch (framed in orange)](bilder/skizze-text-dialog.png)

The dialog has these fields:

| Field | Choices | Default | What it does |
|---|---|---|---|
| **Text** | one line, without a line break | empty | What stands in the sketch. Every character must exist in the font. |
| **Font** | **Geist** · **Geist Mono** | Geist | The font. **Geist Mono** gives every character the same width. Both fonts are built into HalfCube. |
| **Font weight** | a whole number from 100 to 900 | 400 | How thick the strokes are. 100 is very thin, 900 very bold. |
| **Text height** | a length greater than 0 | 10 mm | The height of the capital letters. Lower-case letters and characters with descenders follow it. If you point at the field, a tooltip says the same. |

**Notes on the dialog:**

- The text height takes a number with a unit (see section 4.5). A calculation of numbers such as “2 * 6” is worked out by HalfCube. The field takes no names from the document, and HalfCube remembers the result only as a number.
- Under the fields it says how wide the text is, for example “Width 91.181 mm. A click in the sketch places the text again, dragging turns it.” If something is wrong, a red sentence stands there instead. Enter and **OK** then do nothing.
- A click in the sketch while the dialog is open places the text at a new place. Dragging turns it. What you typed stays.
- **Esc**, the right-click, the cross of the dialog or **Cancel** throw the text away. The tool stays on.

**When the dialog reports something:**

| Message (shortened) | What you can do |
|---|---|
| “Enter the text.” | Type at least one character. |
| “A text is a single line.” | Remove the line break. |
| “The text holds only spaces.” | Write at least one visible character. |
| “The font Geist has no glyph for …” | Remove the character named or choose the other font. |
| “… is not a font weight.” or “The font weight … is outside 100 to 900.” | Type a whole number from 100 to 900. |
| “The height must not be 0.” or “The height must be greater than 0.” | Type a height greater than 0. |
| “The text would be … long. The model allows at most …” | Shorten the text or reduce the height. Together with its position the text must not reach further than 500 m from the origin. |
| “The text has too many outlines …” | The sketch has too many elements. Every letter counts with the segments of its outline. 10,000 points, curves and outline segments are allowed per sketch. Shorten the text. |
| “The fonts are loading …” | Wait a moment. |

**What is made:** The text with its outlines and two points: the start and the end of the baseline. With these points you move and turn the text. The length of the baseline stays fixed, so the text cannot be stretched. No dimension and no constraint is made. The outlines are stored in the document. The text therefore looks the same on every computer. Parts of a letter that overlap are merged by HalfCube into one outline when the text is made. A “t” is therefore one outline without a line in the middle. A letter with a hole has one outline for the outside and one per hole. You do not change the words of a finished text in this version. Delete it and place it again.

**Mirroring and patterns:** A text cannot be mirrored, because its letters would stand backwards. A pattern can copy it (see section 4.27).

## 4.26 Mirror

<!--clip:sketch-mirror-->

With **Mirror** you put the mirror image of points and curves on the other side of a line.

**Selection first:**

1. Without a tool, select the points and curves you want to mirror. With **Shift** you select several.
2. In the group menu **Create**, choose the tool **Mirror**.
3. Click the line to mirror at. This can also be a centre line. As soon as the pointer stands on a suitable line, a preview shows the mirror image.

**Tool first:**

1. Choose **Mirror** without selecting anything first.
2. Click the points and curves you want to mirror one after the other. A second click on an element takes it out of the choice.
3. Click into empty space. This ends the choice.
4. Click the line to mirror at.

Figure 26<!--abb:skizze-spiegeln--> shows the example.

Esc or right-click takes back a choice you are still clicking. A finished choice stays. After the click on the mirror line nothing is open, so a right-click then changes nothing (see section 4.12).

![Mirror: the chosen elements (1) are mirrored at the line (2); the preview (3) shows the mirror image](bilder/skizze-spiegeln.png)

**What is made:** A mirror image of each selected element and, between the two, the constraint **Symmetric**. **The copies follow the source.** If you drag the source or change a dimension, the mirror image moves with it. The mirror image is an element like any other. You can select and dimension it. Source and mirror image have the same line type (see section 4.28). Several selected elements are **one** step in the timeline (“Mirror 1”).

**What gets no mirror image:** Elements that lie on the mirror line or are their own mirror image, for example a circle whose centre lies on the mirror line, or a line across it whose mirror image lies exactly on itself. If nothing is left to mirror, HalfCube refuses. The message “Cannot mirror” says: “This change is not possible: Everything chosen lies on the mirror line or is its own mirror image. There is nothing to copy to the other side.”

**What does not work:**

In these cases HalfCube shows the message “Cannot mirror”. It begins with “This change is not possible:”, then comes the reason:

- The mirror line must not be one of the selected elements: “The mirror line cannot be mirrored with the rest. Choose another line or take it out of the selection.”
- The mirror line needs a length: “The mirror line has no length: its two end points lie on each other.”
- A **text** cannot be mirrored: “Text cannot be mirrored: its letters would read backwards.”
- The **copies of a pattern** cannot be mirrored: “Copies of a pattern cannot be mirrored. Mirror the source and make a pattern of its own on the other side.”

**What happens when you delete:**

- If you delete a mirror image, the source stays. The tie between the two goes with it.
- If you delete the source or the mirror line, the mirror images stay as ordinary elements. They follow nothing any more.

## 4.27 Patterns: rectangular and circular

<!--clip:patternRect-->

A **pattern** puts copies of points and curves in a grid or round a centre. The elements you select are called **sources**. A **place** is a position of the pattern. The sources stand on one place and count in the count. The copies fill the other places.

**Rectangular pattern.**

1. Select the points and curves you want to copy, as in section 4.26: first in selecting, or start the tool and click them, then click into empty space.
2. Choose **Rectangular pattern**.
3. Point the direction of the first row with the mouse. Near an axis (3 degrees) it snaps. The preview shows the copies.
4. Type the **Count**: how many places the row has, the source counted. Tab changes to the **Spacing** between two places, then to the **Angle** of the direction. If you want a second row, go on with **Count 2** and **Spacing 2**.
5. Click, or press Enter.

![Rectangular pattern: a circle is copied to 3 × 2 places. Count (1) and spacing (2) of the first row; at the left the fields of the second row](bilder/skizze-anordnung-rechteckig.png)

| Field | Choices | Default |
|---|---|---|
| **Count** | whole number from 1, also a formula; together with **Count 2** 2 to 500 places | 2 |
| **Spacing** | a length greater than 0, also a formula | 10 mm |
| **Angle** | the direction of the first row, also a formula | the direction of the pointer |
| **Count 2** | whole number from 1, also a formula | 1 |
| **Spacing 2** | a length greater than 0, also a formula | the **Spacing** |

While you type, the fields stand over the dimension lines. They can partly cover copies (see Figure 27<!--abb:skizze-anordnung-rechteckig-->). The second row stands a quarter turn (90°) on, counter-clockwise from the first direction. Esc or right-click sets the typed values back to their start. The chosen sources stay. Count and Count 2 together give the places. The field says so when they are too few or too many (see section 4.29). They are also too many when the copies would be too many values for the sketch (see “Limits” below).

**Circular pattern.**

1. Select the sources as with the rectangular pattern.
2. Choose **Circular pattern**.
3. Click the centre the copies are turned about: an existing point, the origin or a free place. The centre must not be one of the copied points.
4. Type the **Count** of the places round, the source counted (2 to 500, default 2). Tab changes to the **Angle**: the total angle (greater than 0 and at most 360°, default 360°). If you type more than 360°, the field turns red and says: “The angle may be at most 360°.” The field **Count** stands above the field **Angle** (see Figure 28<!--abb:skizze-anordnung-rund-->).
5. Click, or press Enter.

Esc or right-click takes back the centre and the typed values. The chosen sources stay. A new centre starts again at count 2 and 360°. If a field is open, the first Esc closes the field and the second takes back the centre.

At 360° the copies are spread evenly round. With a smaller angle the last copy stands at that angle from the source, and the places are spread evenly in between.

![Circular pattern: a circle is copied to 6 places round the origin; count (1) and total angle (2)](bilder/skizze-anordnung-rund.png)

**What is made:** Copies of all sources on every place. A whole pattern is **one** step in the timeline (“Pattern 1”). The copies are ordinary elements. They have no constraints of their own and follow their source: if you change the source, all copies change. Dimensions and constraints of the source are not copied along.

**Formulas.** Count, spacing and angle may be formulas, also with names from the document, for example “Spacing * 3” (see section 5.10). If a value that the formula uses changes, HalfCube calculates the pattern again. **Spacing 2** follows the spacing of the first row when you do not type it, and the direction of the second row follows the first. They then use its formula too, the direction with “plus 90”. If the count follows a formula, copies come and go with the parameter (see “A count as a formula” in section 5.10). When a parameter changes, the copies afterwards lie in the right places, also in a file that you open again. You change a finished pattern with **Edit pattern** (see section 6.11). It also changes through the values that stand in its formulas.

**What does not work:**

- The copies of a pattern cannot be put in a pattern again. Copy their sources. The message “Pattern not applied” says: “Copies of a pattern cannot be patterned again. Make a pattern of the sources instead.”
- The centre of a circular pattern must not be one of the points that are copied.
- HalfCube takes no more than 500 places.
- HalfCube takes no more than 25,000 copied values per sketch (see “Limits”).

**Limits.** A pattern has at most **500 places**. As long as no constraint and no dimension names a copy, HalfCube calculates only the source and then puts the copies in their places. Even 500 places therefore change almost as fast as the source alone. If you put constraints or dimensions on copies, HalfCube calculates those copies together with the source. Then the limit for **connected groups** applies (see below). In addition there is a limit of **25,000 copied values per sketch**, counted over all patterns together. With ordinary sources you reach the 500 places first.

**Connected groups.** Elements that are tied to each other by constraints and dimensions are calculated by HalfCube as one group. The larger a group, the longer every change takes. That is why HalfCube takes no group that would usually need more than a few seconds. If solving still takes too long, HalfCube stops it and tells you. The sketch then stays as it was. For example, a grid of 250 rectangles joined at their corners works, a grid of 500 no longer does. 150 rectangles that are all tied to one single rectangle by dimensions just about work. If a group becomes too large, HalfCube does not apply the change. Then split the sketch, or remove constraints that tie its parts together, for example on copies of a pattern.

This is how HalfCube counts the values that one place copies:

| What the source contains | Values per place |
|---|---|
| every point of the source (for example start and end of a line, centre of a circle) | 2 |
| a circle in addition | 1 |
| an arc in addition | 3 |
| an ellipse in addition | 3 |

The source itself stands on one place and copies nothing. A point that several parts of the source use counts only once. A rectangle of four lines, for example, copies 8 values per place, so 500 places are just under 4000 values.

While you type the **Count**, the field calculates along. If it is too large, the field turns red and names the highest value, for example "at most 500 places". Enter and a click then do nothing. Make the pattern smaller, or spread it over several sketches. Should the sketch ever have no room left for copied values, the field says: "With this source this sketch has no room left for a pattern (at most 25000 copied values per sketch)."

**What happens when you delete:**

- If you delete a copy, HalfCube switches off its whole place. Everything that stood on this place goes. The other places stay.
- If you delete a source or the centre of the circular pattern, the pattern goes. The other copies stay as ordinary elements.

## 4.28 Line type: construction line and centre line

**Your goal:** An element should bound no area. Or a line should count as a centre line.

Every element of the sketch has a **line type**:

| Line type | What it looks like | Effect |
|---|---|---|
| **Normal** | solid, in the colour of the state | The element bounds areas. |
| **Construction line** | dashed | The element helps with drawing and bounds no area. |
| **Centre line** | dash-dot | Like the construction line. Only lines can be centre lines. |

A construction line or centre line stays in the sketch and can be dimensioned and fixed with constraints. It does not appear as an area, and not as a face when you extrude.

**How to change the line type:**

1. Without a tool, select the elements. They can be lines, circles, arcs, ellipses, splines, conics and texts. Points have no line type.
2. In the **sketch palette**, find the section **Line type** (see section 5.6).
3. Click **Normal**, **Construction line** or **Centre line**. A small line pattern stands before each name: solid, dashed or dash-dot (see Figure 29<!--abb:skizze-linienart-->).

![The section “Line type” of the sketch palette; with a line selected, “Normal” is on](bilder/skizze-linienart.png)

**What you should know:**

- The palette shows the line type of the selection. If the selected elements have different line types, no choice is highlighted.
- If nothing is selected, or nothing selected has a line type, the three choices are grey.
- **Centre line** is grey as soon as something other than a line is among the selection. A hint says: “Only lines can be centre lines.”
- A source and its copies from **Mirror** or a **pattern** always have the same line type. If you change it on one element, it changes on the source and on all copies.
- If the change does not work, the message “Line type not changed” appears (`HC-MAIN-031`, see section 21.4).

**What HalfCube creates as a construction line or centre line by itself:**

- the tool **Centre line**,
- the diagonal of the **Rectangle from the centre** (construction line),
- the line between the centres of the ends of the straight **slot** (centre line),
- the construction circles of the **polygons** (construction lines).

## 4.29 Typing counts

Some fields take a **count**: the sides of a polygon and the places of a pattern. They take a whole number or a formula that gives a whole number.

| Field | Tool | Allowed | Default |
|---|---|---|---|
| **Sides** | **Polygon outside**, **Polygon inside (in a circle)**, **Polygon on an edge** | 3 to 100 | 6 |
| **Count** | **Circular pattern** | 2 to 500 | 2 |
| **Count** | **Rectangular pattern** | from 1, together with **Count 2** 2 to 500 places | 2 |
| **Count 2** | **Rectangular pattern** | from 1 | 1 |

A count has no unit. “6”, “2*3” and `if(Width >= 200 mm; 4; 2)` are fine. “6.5” and “4 mm” are refused by the field. The field then turns red. How a count follows a parameter is described in section 5.10. A sentence below says what is allowed. Enter and a click do nothing until the number is right. You work with Tab, Enter and Esc as in section 4.5.

| Message | When |
|---|---|
| “6.5” is not a whole number. Type a whole number from 3 to 100. | The text is not a whole number. The limits are those of the field. |
| At least 3 sides. You typed 2. | Too few sides. |
| At most 100 sides. You typed 120. | Too many sides. |
| At least 2 places. You typed 1. | Too few places in a circular pattern. |
| At least 1 place. You typed 0. | A count of the rectangular pattern is below 1. |
| At most 500 places. You typed 600. | Too many places. |
| At least 2 places together: 1 × 1 gives 1. | Count times Count 2 gives too few places. |
| At most 500 places together: 30 × 30 gives 900. | Count times Count 2 gives too many places. |
| With this source at most 101 places fit (each place copies 8 values, at most 800 per sketch). | The places would copy too many values. The numbers depend on the source (see section 4.27). |

# 5 Fixing sketches: dimensions and constraints

A sketch that only consists of drawn lines can still be moved and bent. With **dimensions** and **constraints** you tell HalfCube exactly how it should look. A **dimension** is a number: a length, a diameter, a distance or an angle. A **constraint** is a rule without a number, for example “this line is horizontal” or “these two lines are equally long”. This chapter shows how you set both and how you can tell whether the sketch is finished.

## 5.1 Why a sketch should be fixed

A freshly drawn sketch is movable. The number of these movements is called the **degrees of freedom**. A degree of freedom is one way in which the sketch can still change without breaking a dimension or a constraint. Every dimension and every fitting constraint takes away one degree of freedom.

| Example | Degrees of freedom | What still moves |
|---|---|---|
| A free line | 4 | Both end points, each left and right and up and down |
| A freely drawn rectangle | 4 | The position (2), the width, the height |
| A circle with its diameter | 2 | The position |
| A rectangle with one corner on the origin | 2 | The width and the height |
| The same rectangle with dimensions for width and height | 0 | Nothing any more |

A sketch with 0 degrees of freedom is called **fully defined**. Nothing can then wander by accident, not even when you change a dimension later. HalfCube shows you the state by the colour of the lines and in the sketch palette (see section 5.6).

> [!NOTE]
> A closed area is enough for extruding. The sketch does not have to be fully defined for that. Fully defined sketches are more dependable, though, because nothing shifts by itself.

**The origin** is the zero point of the sketch, the point where the two axes cross. It and the two axes are fixed. You can refer to them to anchor a shape: put a point on the origin or measure the distance to it.

## 5.2 Dimensioning

<!--clip:dimension-->

With the tool **Dimension** (key D) you fix a number. The dimension results from what you click. Here is an example: you set the length of a line.

1. Switch **Dimension** on.
2. Click the line. The hint at the top left now reads: “Click into empty space to place the length. Or pick a second line (angle), a point or the edge of a circle or arc.”
3. Move the pointer next to the line. The number with the current value follows the pointer, with dimension line and arrows.
4. Click into empty space. The number stays at this place.
5. A value field opens. It shows the measured value, and the value is selected.
6. Type the new value. You can add a unit (see section 4.5). The sketch follows while you type.
7. Press **Enter**. The dimension applies.

Figure 30<!--abb:mass-eingabe--> shows the value field with “60” typed.

![Placing a dimension: click the line, type the value, press Enter](bilder/mass-eingabe.png)

**Good to know:**

- With **Esc** or a right-click you leave the value as it is. The dimension then stays in the sketch with the measured value.
- Placing, typing and Enter together are one step for **Undo** (Ctrl + Z).
- Every dimension has a name, for example “d3”. If you point at the number, the hint names the name and the value, for example “d3 · 40 mm”. The count runs through the whole document. With the name you can use the dimension in a formula (see section 5.10).
- The tool stays on. You can set the next dimension at once.
- The two axes cannot be dimensioned. The origin counts as a point. You can click it even when a filled area, a dimension line or a number lies over it.
- If the thin line that connects a dimension with the measured place runs exactly along a line of the sketch, a click takes the line. You grab the dimension at its number or its dimension line.
- The value field shows a measured length rounded. A value you type counts exactly as typed, even if it looks the same as the one shown. If you leave the field untouched, the measured value stays.

**Dimensioning an arc:** With an arc, the position of the number decides what HalfCube measures. You do not choose the kind beforehand.

1. Switch **Dimension** on and click the arc. The hint at the top left names the rule: “Click into empty space to place the dimension: inside the arc the radius, beyond it the arc length, on the side without the arc the diameter. Or pick a line, a point or a circle.”
2. Move the pointer. The number follows it and already shows what would be measured.
3. Click where the number should be. A value field opens.
4. Type the value and press **Enter**.

Picture two straight lines from the centre of the arc to its two ends. The area between them is called the **wedge** of the arc here, like a slice of a cake. This is how HalfCube reads the position of the number:

- If the number lies in the wedge, no more than a little beyond the arc, HalfCube measures the **radius**. The number has an R in front. This also applies right after you click the arc.
- If the number lies in the wedge but further out, HalfCube measures the **arc length**. That is the length of the arc along the curve. The dimension line is a second arc with arrows, laid round the outside of the first one, with extension lines to the ends. The number has no sign in front.
- If the number lies on the side without the arc, that is outside the wedge, HalfCube measures the **diameter** of the circle the arc lies on. The number has a Ø in front.

Figure 31<!--abb:mass-bogen--> shows two identical arcs. On the left one, the radius (mark 1) stands inside the wedge and the arc length (mark 2) beyond the rim. On the right one, the diameter (mark 3) stands on the side without the arc.

![Dimensions on an arc: 1 radius, 2 arc length, 3 diameter](bilder/mass-bogen.png)

There are two arcs because radius and diameter fix the same size. If an arc already has a radius, a diameter becomes only a reference dimension (see section 5.4).

If you click a line, a point, or a circle or arc after the arc, HalfCube measures the shortest distance instead (see section 5.3). With **Esc** or a right-click you take the pick back as long as you have not placed the number.

**Dimensioning an ellipse or an elliptical arc:** Here it matters where on the curve you click. The **major axis** is the long axis of the ellipse, the **minor axis** the short one. A **semi-axis** runs from the centre to the curve.

1. Switch **Dimension** on and click the curve near the end of the semi-axis you want to measure. The hint at the top left names the rule: “Click into empty space to place the semi-axis whose end is nearer to the first click (otherwise the one you hold the dimension along).”
2. Move the pointer. A dimension line from the centre along the semi-axis shows what would be measured.
3. Click into empty space. A value field opens.
4. Type the value and press **Enter**.

If your click is clearly nearer to the end of one semi-axis, HalfCube measures that one: the **major radius** on the long one, the **minor radius** on the short one. If it is about as far from both ends, the direction in which you hold the number decides. Seen from the centre: if the number is nearer to the major axis, HalfCube measures the major radius, otherwise the minor radius. The number has no sign in front.

Figure 32<!--abb:mass-ellipse--> shows an ellipse with two dimension arrows from the centre to the ends of the semi-axes. Mark 1 is the major radius, mark 2 the minor radius.

![Dimensions on an ellipse: 1 major radius, 2 minor radius](bilder/mass-ellipse.png)

An elliptical arc has no arc length dimension. HalfCube does not measure a distance to an ellipse: after the ellipse you cannot pick a second element.

**Changing a dimension later:**

1. Double-click the number. Or press Enter or F2 when the number has the keyboard focus.
2. Type the new value or a formula. If the dimension already has a formula, it stands in the field.
3. Press **Enter**. With **Esc** you bring the old value back.

**Deleting a dimension:** Click the number and press **Delete**. If a formula still uses the dimension, HalfCube refuses to delete it (see section 5.10).

**Moving a dimension:** You can drag the number of a dimension, and with it the dimension line, to another place. This works while you are selecting, that is, when no other tool is on.

1. Press on the number or on the dimension line and hold the mouse button.
2. Drag the dimension to where it should stand. The number stays under the pointer and the dimension line follows it.
3. Release the mouse button. The whole drag is **one** step for **Undo**.

Only the place of the number moves. The value stays and the sketch is not solved again. **Esc** or a right-click during the drag puts the number back where it was. A double-click on the number still changes the value.

**Snapping to neighbouring dimensions:** When you drag a length dimension (**Length**, **Horizontal distance**, **Vertical distance**), the number snaps to the dimensions that run in the same direction. A thin dashed guide in the colour of the dimension numbers shows what it rests on. The snapping reaches 8 pixels, the same at every zoom.

- **Same row:** The dimension line lies on one line with the dimension line of a parallel neighbour. Two dimensions that stand next to each other line up this way.
- **Equal spacing:** The dimension line lies beyond the outermost row at the same distance as the two outermost rows are apart from each other, or exactly in the middle between two rows. This makes a series of equal spacings.
- **Numbers above each other:** The number stands exactly above or below the number of a neighbour in another row.

Hold **Ctrl** to switch the snapping off and place the dimension freely. When you let go of the key it snaps again at once, even without moving the mouse. **Alt** is not free for this: Alt and drag turns the view. Angles, radii, diameters, arc lengths and ellipse radii can be moved too, but they snap to nothing. HalfCube never arranges dimensions by itself. The snapping only helps while you drag a dimension.

The checkbox **Dimensions** in the sketch palette hides all dimensions of the sketch and shows them again (see section 5.6).

## 5.3 Which dimensions there are

You do not have to choose the kind of dimension. It results from what you click one after the other.

| You click | The dimension | How you place it |
|---|---|---|
| A line | **Length** of the line | Then click into empty space |
| The edge of a circle | **Diameter** of the circle (the number has a Ø in front) | Then click into empty space |
| The edge of an arc | **Radius** (R in front of the number), **Arc length** or **Diameter** of the circle the arc lies on (Ø in front of the number), depending on where the number is | Click where the number should be. Its position decides (see section 5.2). |
| An ellipse or an elliptical arc, near the end of a semi-axis | **Major radius** or **Minor radius** | Then click into empty space (see section 5.2) |
| Two points (also the origin or the centre of a circle) | **Length** (the straight distance), **Horizontal distance** or **Vertical distance** | Click where the number should be. Its position decides (see below). |
| Two lines that are not parallel | **Angle** between the lines | Click where the number should be. Its position decides (see below). |
| Two parallel lines | **Length** (the distance of the lines) | Click where the number should be |
| A point and a line | Shortest distance (called **Length** in the program), measured at right angles to the line | Click where the number should be |
| A point and the edge of a circle or arc, a line and the edge of a circle or arc, or two edges of circles or arcs | Shortest distance (called **Length** in the program) | Click where the number should be |

**Two points:** After the second point you click where the number should be. While you move, the number already shows what would be measured.

- If the number lies inside the rectangle that the two points span as corners, HalfCube measures the straight distance (**Length**).
- If it lies above or below, HalfCube measures the **Horizontal distance**.
- If it lies beside, HalfCube measures the **Vertical distance**.

**Two lines:** Two lines form four angles. The angle in whose area you hold the number is measured.

**Circles:** A circle has a dimension for the diameter from the start (see section 4.8). You change it by double-clicking its number.

**Arcs:** The position of the number decides whether HalfCube measures the radius, the arc length or the diameter (see section 5.2). If you then pick a line, a point, or a circle or arc, HalfCube measures the shortest distance. The edge of an arc counts as the whole circle the arc lies on. The centre of an arc counts as a point.

**Ellipses and elliptical arcs:** The click near the end of a semi-axis decides whether HalfCube measures the major radius or the minor radius (see section 5.2). HalfCube measures no distance to an ellipse. An elliptical arc has no arc length dimension.

**The dimensions of the further elements:** The tool **Dimension** measures points, lines, circles, arcs and ellipses. Some dimensions are also made by the drawing tools when you type the value while drawing (see section 4.14):

| Dimension | What the number looks like | Made by |
|---|---|---|
| **Radius** | R in front of the number | **Arc by centre point** and **Tangent arc** (arc radius), **Circle by 2 tangents** |
| **Diameter** | Ø in front of the number | **Circle by 2 points**, **Polygon outside** and **inside** (the construction circle), **Slot** (the width) |
| **Major radius** and **Minor radius** | the number at the semi-axis | **Ellipse** |
| **Length** | the number at the segment | **Centre line**, **Line from the centre**, **Rectangle by 3 points**, **Rectangle from the centre**, **Polygon on an edge** |
| **Angle** | the number at the angle arc | **Centre line** and **Line from the centre**, when the line lies slanted |
| **Offset** | the number with a small symbol beside it | the tool **Offset** (see section 6.8) |

You change such a dimension later like any other with a double-click on the number (see section 5.2).

If there is no distance between two things, HalfCube sets no dimension and says so: “There is no distance between these two: they touch or overlap.” This applies, for example, to two circles that cross. A **Horizontal distance** or **Vertical distance** of exactly 0 is possible, however, when the two points do not coincide: if one point lies exactly above or beside the other, HalfCube sets the dimension with 0 and so keeps the two points in line.

## 5.4 Reference dimension

A **reference dimension** only displays a number. It fixes nothing. You recognise it by the **brackets** around the number and by its paler colour, for example “(40)”. It always shows the value the sketch has right now and changes along with it.

A reference dimension comes about in four ways:

- **By itself:** You set a dimension for something the sketch already fixes. An example is the distance between two corners when width and height are already dimensioned. HalfCube then creates it as a reference dimension at once and says: “Already fixed: added as a reference dimension. Double-click the existing dimension to change it.”
- **By your choice:** You type a value that contradicts the sketch. The message then offers **Add as reference dimension** (see section 5.8).
- **On fixed geometry:** If you only measure between things that are fixed anyway (origin, axes, edges of a body face), HalfCube creates a reference dimension (see section 8.4).
- **By switching:** You switch an existing dimension (see below).

A reference dimension cannot be set to a value. You can delete it with **Delete**.

**Switching an existing dimension**

1. Select exactly one dimension by clicking its number.
2. A card appears under the hint line. For a driving dimension it reads **As reference dimension**, for a reference dimension **As driving dimension**.
3. Click the card. The dimension changes its kind. This is one step that **Undo** takes back.

The number stays the same and nothing in the sketch moves. A dimension that becomes a reference dimension now shows its value in brackets only. A reference dimension that drives again takes the value it measures right now. If the dimension would over-constrain the sketch or contradict it, HalfCube does not switch silently. The message **Dimension contradicts the sketch** then names what is in the way, but it offers no reference dimension, because the dimension is one already. The sketch stays as it was. If a formula uses the dimension, HalfCube refuses to turn it into a reference dimension and says so in a message. The card only appears while no tool is working and no value is being typed.

## 5.5 Constraints

A **constraint** sets a rule without naming a number. An example: “This line lies horizontally.” The tools for it are in the group **Constraints** of the toolbar. Figure 33<!--abb:mass-abhaengigkeiten--> shows the group and symbols in the sketch. The group and one symbol (Horizontal) are framed in orange.

![The group Constraints and its symbols in the sketch](bilder/mass-abhaengigkeiten.png)

### The buttons and the menu

The group has eight small buttons in two rows:

- top row: **Coincident**, **Horizontal**, **Vertical**, **Fix**,
- bottom row: **Tangent**, **Parallel**, **Perpendicular**, **Equal**.

Six more tools and the menu entry **Add constraints automatically** are in the group menu. None of the tools has a key.

**How to open the group menu:**

1. Click the name of the group, **Constraints**. A small arrow stands to the right of it.
2. The menu opens (see Figure 34<!--abb:skizze-abhaengigkeit-leiste-->). The group name is framed in orange there.
3. Click the tool. The menu closes and the tool is on.

![The group menu of the constraints](bilder/skizze-abhaengigkeit-leiste.png)

Thin lines divide the menu into three blocks:

- **Point on curve** and **Midpoint**,
- **Concentric**, **Collinear**, **Symmetry** and **Curvature**,
- **Add constraints automatically**. This is not a tool for picking, but a command for the whole sketch (see further down in this section).

### How to set a constraint

There are two ways.

**Tool first:**

1. Click the button or the menu entry of the constraint. Point at a button first to see its name.
2. The hint at the top left says what to pick, for example “Parallel: pick two lines (an axis works too).”
3. Point at an element. If it lights up, it fits as the next pick. If it does not fit, nothing lights up.
4. Click the elements one after the other. After the last click the constraint applies.

The tool stays on. You can set the next constraint at once. Esc switches it off.

**Selection first:**

1. Without a tool, select the elements, for example two lines. With **Shift** you select several (see section 4.13).
2. Click the button or the menu entry of the constraint, for example **Parallel**.
3. If the selection fits, the constraint applies at once. The selection is cleared afterwards and selecting stays on. If it does not fit, the button switches the tool on and you carry on choosing.

**Good to know:**

- A click on an element that does not fit changes nothing. Sometimes the hint at the top left says why, for example “Two lines cannot be tangent. To make them run on in one line, use “Collinear”.”
- The order of the picks does not matter. Only with **Symmetry** does the mirror line come last when you pick with the tool.
- **Right-click** or **Esc** takes back the last pick. The tool stays on and the picks before it stay (see section 4.12). If nothing is picked any more, Esc switches the tool off.
- The **Space bar** switches on again the tool you used last (see section 4.4).
- There is no preview. The sketch calculates after the last click and moves until the rule holds.
- Every constraint is one step for **Undo**.

### What each constraint does

| Constraint | You choose | Effect |
|---|---|---|
| **Coincident** | Two points (the origin counts too), or a point and a curve | The two points coincide. With a point and a curve the point lies on the curve. |
| **Horizontal** | A line | The line lies horizontally. |
| **Vertical** | A line | The line lies vertically. |
| **Fix** | A point or a curve | What you chose stays where it is. A second click releases it again (see below). |
| **Tangent** | Two curves | The two touch without a kink (see below). |
| **Parallel** | Two lines (or a line and an axis) | The two run parallel. |
| **Perpendicular** | Two lines (or a line and an axis) | The two meet at a right angle. |
| **Equal** | Two lines, two circles or arcs, or two ellipses or elliptical arcs | The lines are equally long, the circles and arcs have the same radius, the ellipses the same radii. |
| **Point on curve** | A point and a curve: line, circle, arc, ellipse, elliptical arc, spline or conic (the order does not matter) | The point lies on the curve. |
| **Midpoint** | A point and a line or an arc | The point stays in the middle of the line or the arc. |
| **Concentric** | Two of: circle, arc, ellipse, elliptical arc | Both have the same centre. If they have it already, HalfCube takes nothing and says so: “Both already share the same centre.” |
| **Collinear** | Two lines (or a line and an axis) | The two lie in one line, that is, on a common straight line. |
| **Symmetry** | Two points or two curves of the same kind, then the mirror line | The two lie as mirror images about the mirror line. With two points a point works as the mirror too. |
| **Curvature** | Two curves that meet at an end point | The two run into each other there without a kink and without a jump in the bend (see below). |

The following figures show the constraints with examples. The orange numbers belong to the paragraphs.

**Coincident.** Two lines meet at a point. The symbol (1) sits at that point (see Figure 35<!--abb:skizze-abhaengigkeit-koinzident-->).

![Coincident: two lines end at the same point](bilder/skizze-abhaengigkeit-koinzident.png)

**Horizontal and Vertical.** The lower line is horizontal (1), the right one vertical (2). The symbol sits on the line (see Figure 36<!--abb:skizze-abhaengigkeit-waagerecht-senkrecht-->).

![Horizontal (1) and Vertical (2)](bilder/skizze-abhaengigkeit-waagerecht-senkrecht.png)

**Fix.** Both end points of a line are fixed (1 and 2). Each carries a padlock. Fix also works with a whole curve (see Figure 37<!--abb:skizze-abhaengigkeit-fest-->).

![Fix: two fixed end points](bilder/skizze-abhaengigkeit-fest.png)

**Tangent.** A line touches a circle (1). A line runs on from the end of an arc without a kink (2). The symbol sits at the point of contact (see Figure 38<!--abb:skizze-abhaengigkeit-tangential-->).

![Tangent: line at a circle (1) and line at the end of an arc (2)](bilder/skizze-abhaengigkeit-tangential.png)

**Parallel and Perpendicular.** Two lines run parallel (1), two meet at a right angle (2). Each of the two lines carries a symbol (see Figure 39<!--abb:skizze-abhaengigkeit-parallel-senkrecht-->).

![Parallel (1) and Perpendicular (2)](bilder/skizze-abhaengigkeit-parallel-senkrecht.png)

**Equal.** Two arcs have the same radius (1), two lines are equally long (2). Here too each of the two elements carries a symbol (see Figure 40<!--abb:skizze-abhaengigkeit-gleich-->).

![Equal: two arcs (1) and two lines (2)](bilder/skizze-abhaengigkeit-gleich.png)

**Point on curve and Midpoint.** A line starts on a circle (1) and ends in the middle of a second line (2). The symbol sits at the point (see Figure 41<!--abb:skizze-abhaengigkeit-punkt-auf-kurve-mitte-->).

![Point on curve (1) and Midpoint (2)](bilder/skizze-abhaengigkeit-punkt-auf-kurve-mitte.png)

**Concentric, Collinear and Symmetry.** Two arcs have the same centre (1). The symbol stands near that centre. Two lines lie in one line (2). Two points lie as mirror images about a line (3). With Collinear and Symmetry each of the two elements carries a symbol. The mirror line carries none (see Figure 42<!--abb:skizze-abhaengigkeit-konzentrisch-kollinear-symmetrisch-->).

![Concentric (1), Collinear (2) and Symmetry (3)](bilder/skizze-abhaengigkeit-konzentrisch-kollinear-symmetrisch.png)

### Fix: fixing and releasing

**Fix** switches:

- If you click something that is not fixed yet, it becomes fixed.
- If you click something that is already fixed, it is released again. The hint reads “Fix released.”
- If you pick several elements at once and all are fixed already, HalfCube releases all. If only some are fixed, the others become fixed.
- Every switch is one step for **Undo**.

A fixed point carries a padlock as its symbol. In the timeline and in messages the constraint is called **Fixed**.

### Tangent

**Tangent** means: two curves touch and have the same direction there. There are three cases:

- A **line** and a **circle**, an **arc**, an **ellipse** or an **elliptical arc** touch at any place. So do two circles or arcs.
- All other pairs work only at a shared **end point**. Both curves must have an end, for example an arc and a spline or two conics.
- Two lines do not work. If you want them to run on in one line, use **Collinear**. An ellipse works only with a line.

If you pick a pair that does not work, the hint at the top left says why.

### Curvature

The **curvature** says how strongly a curve is bent at a place. A small circle is strongly curved, a line not at all. The constraint **Curvature** makes the transition between two curves as smooth as possible. At their shared end point both have the same direction and the same curvature. You see no kink and no jump in the bend. Figure 43<!--abb:skizze-abhaengigkeit-kruemmung--> shows an arc that a spline continues. The symbol (1) sits at the shared end point.

![Curvature: an arc and a spline run smoothly into each other](bilder/skizze-abhaengigkeit-kruemmung.png)

**How to set it:**

1. Open the group menu and choose **Curvature**.
2. Pick the first curve. It must have an end: a line, an arc, an elliptical arc, an open spline or a conic.
3. Pick the second curve that joins at the same end point.

If the two curves are tangent already, the curvature replaces the tangent in one step. The hint reads “Tangent replaced by curvature.”

**What does not work:**

- A circle, an ellipse and a closed spline have no ends. The hint reads: “A circle, an ellipse and a closed spline have no end points; curvature needs a shared end point.”
- Two lines have no curvature. If you want them to run on in one line, use **Collinear**.
- A line is straight, but an arc, elliptical arc or conic is curved at every point. They cannot have the same curvature where they meet. A line and a spline work.
- The two curves must meet at a shared end point.
- A curve cannot be joined to itself.

### Polygon

**Polygon** is a constraint that you do not set with a tool of its own. It is made when you draw a polygon (see section 4.19). It says two things: all corners lie on the construction circle, and all sides are equally long. The polygon has only **one** symbol, in the middle of its construction circle.

- **Delete** on this symbol removes the rule. The lines and the construction circle stay where they are.
- If you delete a side, a corner or the construction circle, the rule goes away completely. The other sides stay as ordinary lines.

### Symbols in the sketch

At the geometry sits a small box with its symbol for every constraint. It stands at the point, at the joint or at the line it is about. If a constraint holds for two elements, each carries one.

**You work with the symbols only while selecting, with no tool on:**

- **Point at a symbol.** The elements it is about light up. The symbol gets a dark frame (see Figure 44<!--abb:skizze-abhaengigkeit-symbol-hover-->).
- **Click a symbol.** It is then selected and carries a ring.
- **Press Delete.** The selected constraint is removed.
- If you point at a curve or a point, its symbols get the dark frame too.

![Pointing at a symbol highlights the two lines](bilder/skizze-abhaengigkeit-symbol-hover.png)

If a tool is on, your clicks go through the symbols to the geometry below. This holds for every tool, also for **Dimension** and the constraint tools. The symbols stay visible. Only the tool for selecting makes them operable.

The checkbox **Constraints** in the sketch palette hides all symbols and shows them again (see section 5.6).

**The states of a symbol.** The frame shows whether everything is fine with the constraint. You can tell the state without colours too (see Figure 45<!--abb:skizze-abhaengigkeit-zustaende-->). From left to right the figure shows these three states:

| State | What the symbol looks like | Meaning |
|---|---|---|
| Fine | Narrow, calm frame | The constraint holds and is useful. |
| Partly determined already | Dashed frame in the notice colour (orange in the theme “Precision”) | Something else already fixes part of it. The sketch is still solved (see section 5.6). |
| Contradiction or duplicate | Heavy red frame and a small corner mark at the top right | The constraint contradicts other constraints or dimensions, or it fixes again something that is fixed completely already. |

![The states of a symbol: fine, partly determined already, contradiction](bilder/skizze-abhaengigkeit-zustaende.png)

### Constraints that HalfCube creates by itself

- A rectangle gets two constraints **Horizontal** and two **Vertical** (see section 4.7).
- A line close to the horizontal or vertical gets **Horizontal** or **Vertical**. When you draw a line, **Tangent**, **Perpendicular** and **Parallel** come in as well (see section 4.6).
- A point that snaps to a curve is bound to it (**Point on curve**). A point that snaps to another point is joined to it (see section 4.9).
- The further drawing tools make constraints that you can also set yourself. **Tangent** is made by the tangent arc, the circle by tangents, the polygon outside and the slot. **Midpoint** is made by the line, the rectangle and the slot from the centre. **Symmetric** is made by the circle by 2 points and by Mirror. The rectangle by 3 points sets **Parallel** and **Perpendicular**, the slot sets **Equal**. The polygon sets the constraint **Polygon**. Which tool sets what is in sections 4.15 to 4.27. The symbols appear in the sketch like the others. A click selects them, **Delete** removes them.
- With the menu entry **Add constraints automatically** HalfCube sets many at once (see below). If you switch it on in the settings, this also happens when you finish the sketch.

### Adding constraints automatically

You have drawn a sketch loosely. The lines already look horizontal, vertical and joined, but nothing is fixed. The menu entry **Add constraints automatically** sets the constraints that the sketch itself suggests.

**How to proceed:**

1. Open the group menu **Constraints** and click **Add constraints automatically** (see Figure 46<!--abb:skizze-abhaengigkeit-automatisch-menue-->). The entry is framed in orange there.
2. You need do nothing more. The command works at once and then goes back to selecting.
3. The hint at the top left names the result, for example “8 constraints added.” (see Figure 47<!--abb:skizze-abhaengigkeit-automatisch-->). It is framed in orange there.

![The menu entry “Add constraints automatically”](bilder/skizze-abhaengigkeit-automatisch-menue.png)

![The result: eight constraints on a loosely drawn rectangle](bilder/skizze-abhaengigkeit-automatisch.png)

The figure shows the result on four loosely drawn lines. The four corners are joined (Coincident), two lines are horizontal and two vertical.

**What HalfCube sets.** In this order each rule takes precedence over the following ones:

| Constraint | When |
|---|---|
| **Coincident** | Two different points are at most 0.05 mm apart. |
| **Point on curve** | A point lies at most 0.05 mm from a line, a circle, an arc or an ellipse, but not at its end. |
| **Horizontal** or **Vertical** | A line deviates at most 0.5° from the horizontal or vertical. |
| **Tangent** | A line and an arc, or two arcs, end at the same point and run on there in the same direction with at most 0.5° deviation. |
| **Perpendicular** | Two lines end at the same point and meet at a right angle, with at most 0.5° deviation. |
| **Parallel** | Lines of the same direction (at most 0.5° difference) that are not horizontal or vertical already. Each line is made parallel to the next one, not to all the others. |
| **Concentric** | The centres of circles, arcs or ellipses are at most 0.05 mm apart. |

**What HalfCube does not set:**

- **Equal**, **Symmetry**, **Midpoint**, **Curvature** and **Fix**.
- Dimensions.
- Constraints to the origin, to the axes and to the edges of a body face.
- Constraints for the copies of a pattern.

**Good to know:**

- The limits 0.05 mm and 0.5° are fixed. They do not depend on the zoom. There is no setting for them.
- HalfCube replaces nothing. What is in the sketch already stays.
- If a constraint would repeat something or contradict what is there, HalfCube leaves it out.
- All together is **one** step for **Undo**.
- If HalfCube finds nothing, the hint says “No matching constraints found.”
- With a very large sketch the time may not be enough for all checks. The hint then also says “Not all checked, run the command again.” Run it once more then.
- The **Space bar** repeats the command if it was your last tool.

**Automatically when finishing:** You can also let HalfCube run the command when you finish every sketch. You switch this on in the settings (see section 16.11). At the start it is off.

### What does not work

- The origin and the axes are fixed. HalfCube does not create a constraint between only such things. This also holds for the edges of a body face. The hint reads: “The edges of the face, the origin and the axes are fixed. The constraint needs an element of the sketch itself.”
- Not every constraint works on projected curves. Section 8.4 says which do.
- **Horizontal** and **Vertical** take a line. Two points alone you cannot align with them.
- If a constraint contradicts the sketch, it is not applied (see section 5.8).
- A constraint that would shrink a curve to a length or radius of zero is refused. This also applies to a spline whose points would all fall onto one point and to a conic whose ends would meet. The curve stays as it is. An example: **Horizontal** and **Vertical** on the same line. The message names the constraint that the new one contradicts, for example “Contradicts: Horizontal: Line 1”. If such a pair is already in a file, the failed sketch step names both constraints (see section 9.12).
- A line that lies across, or nearly across, the chosen direction is turned into that direction with **Horizontal** or **Vertical**; its length stays the same. The same holds for **Parallel** and **Perpendicular**: the line is turned into the required direction relative to the other line and keeps its length.
- If you drag an end point onto the other end point of the same line, it stays at the last position that is still allowed.

## 5.6 The state of the sketch and the sketch palette

The **sketch palette** is a panel on the right of the view, under the axis navigator. It is there as long as a sketch is open. From top to bottom it shows:

- The **name of the sketch** (for example “Sketch1”) and, to the right of it, the **plane** (“Top (XY)”) or the face (“Face of Body1”).
- The **status** with a line pattern, a word and a short explanation. On the right is a small field for “What is still missing” (see section 5.7).
- The **display** with six checkboxes: **Constraints**, **Dimensions**, **Profile**, **Points**, **Construction geometry** and **Projected geometry**. They show and hide the symbols of the constraints, the dimensions, the highlight of the closed areas, the points, the construction and centre lines, and the projected edges. At the start all are on. What exactly they hide is under “Switching the display” below.
- The **line type** with the choices **Normal**, **Construction line** and **Centre line**. They act on what you selected (see section 4.28).
- The button **Finish sketch**.

The palette does not change its size when the status changes. If the window is too low for the whole palette, the column it stands in scrolls. Figure 48<!--abb:mass-zustand--> shows three states. It shows the visible upper part of the palette: the name, the status with its field and the display. The rest of the palette is cut off at the bottom.

![The sketch palette shows the state of the sketch](bilder/mass-zustand.png)

The status has six states:

| Word | When | Line pattern |
|---|---|---|
| **Empty sketch** · no elements yet | Nothing drawn yet. “Pick a tool and draw.” | The pattern is grey and dashed. |
| **Drawing** | A tool has started an element, but the sketch is still empty. | The pattern is grey and dashed. |
| **Under-defined** · *n* degrees of freedom | Dimensions or constraints are still missing before nothing can move any more. | Muted red, the end points are hollow. |
| **Fully defined** · 0 degrees of freedom | Every line is fixed. The sketch is ready to extrude. | Green or blue (setting, see section 5.9), the end points are filled. A check mark stands next to the word. |
| **Over-defined** | A value you are just typing contradicts the sketch. | Strong red. A warning sign stands next to the word. |
| **Not solvable** | The sketch cannot be solved with this value. | Strong red. A warning sign stands next to the word. |

You only see “Over-defined” and “Not solvable” briefly, while you type in a value field. With **Enter** the message then opens (see section 5.8), with **Esc** the old value comes back.

The lines in the sketch have the same colours as the pattern. They apply to each element on its own: a line that is already fixed is green, even if another line is still movable. The shades depend on the colour theme (see section 16.2). The information above describes the standard theme “Precision”.

**Switching the display:** The six checkboxes under **Display** are switches for your work. They change only what you see: the sketch itself stays as it is, nothing is saved, and no step for **Undo** is made. The checkboxes belong to the whole window. The next sketch still has them as you left them, and at the next start of the program all are on again. The first two hide the symbols of the constraints and the dimensions (see sections 5.2 and 5.5). The other four:

| Checkbox | Hides |
|---|---|
| **Profile** | The inner band or the fill of the closed areas (see section 5.9). |
| **Points** | The points of the sketch: end points, centres and free points, the projected corners too. The origin stays. |
| **Construction geometry** | Construction lines, centre lines and other helper elements (see section 4.28), and the points that belong only to them. A corner that a normal line shares with them stays. |
| **Projected geometry** | The edges of the body face the sketch lies on, with their corners and centres (see section 8.3). |

What is hidden is really gone: you do not see it, and you can neither click nor select it. New points do not snap to it, and the snap points on curves do not apply there. An example: with **Profile** off, a click into a closed area selects no region. With **Points** off, a click on an end point selects the line. What was selected and is then hidden is no longer selected afterwards. If you draw a construction line while **Construction geometry** is off, you see it only while you draw it. Afterwards it is hidden. Switch the checkbox on again to see it. The symbols of the constraints and the dimensions belong to the checkboxes **Constraints** and **Dimensions**: they stay visible even when the element they belong to is hidden.

**Partly determined already:** Sometimes a constraint fixes something that others already fix in part. An example: with an ellipse you fix the centre and both axis ends with **Fix**. The third fixing repeats a part of what the first two already determine. This is no error. HalfCube accepts the constraint and solves the sketch. It shows you two things (see Figure 49<!--abb:skizze-abhaengigkeit-teilweise-->). The figure shows only the lower part of the palette: the last checkboxes of the **Display**, the **Line type** and **Finish sketch**, and the note field below it. The upper part of the palette is cut off.

1. The symbol of the constraint has a dashed frame in the notice colour.
2. A small field under the sketch palette, below the button **Finish sketch**, says “Partly determined already:” and names the constraints and dimensions concerned. After that it says: “The sketch is still solved.”

![A constraint that is partly determined already: dashed symbol (1) and note field under the palette (2)](bilder/skizze-abhaengigkeit-teilweise.png)

The field appears only as long as there is something like this. You need do nothing. If you want to get rid of the field, delete the constraint or dimension it names.

**Already determined by:** The same field also appears when you add a constraint or dimension that the sketch already fixes, and the sketch accepts it and solves anyway. An example: two lines lie a little askew, and a Perpendicular constraint is added next to a Horizontal and a Vertical constraint that already do the same. The field then says “Already determined by:” and shows the constraints and dimensions that already fix it, each as a button. Clicking a name selects that element, and hovering over it lights it up. No dialog opens. The field goes away with your next action: a click in the sketch, a key, a new edit or a change of tool. Clicking a name in the field does not count. If the constraint is already refused when you add it, you see the dialog with “Already determined by:” instead (see section 5.8).

## 5.7 “What is still missing”

If the sketch is still movable, HalfCube tells you what is still missing and how you fix it. The field for this sits on the right in the line **Status**. It is small and shows:

- a **number** if something is still open, for example “2”,
- a **check mark** if everything is defined,
- a **warning sign** if the sketch has a problem (contradiction or not solvable).

If you point at it, the hint names it, for example: “What is still missing: 2 open. Show the list.” Splines, conics and text have entries of their own (see the table below), and the field counts them.

The list knows points, lines, circles, arcs, ellipses and elliptical arcs. If the sketch holds a spline, a conic or text, though, the list cannot say what is missing for those other shapes. If one of them is still free, the sentence “For the other shapes of this sketch the list cannot say what is missing as long as the sketch holds splines, conics or text.” stands under the entries. Without such a free shape it does not appear. Slots and polygons are included because they consist of lines, arcs and circles. If the list still cannot name what is missing for a sketch, it says: “The sketch is not fully determined yet (*n* open), but this list cannot say what is missing for it.”

**To open the list:**

1. Click the small field. The list **What is still missing** opens under the palette, over the view.
2. Read the entries. Each begins with a bold keyword, for example **Position free:**, and then says in one sentence what you can do.
3. Point at an entry. The elements it is about light up in the view.
4. Click an entry to select these elements and bring them into view.
5. Close the list with a click on the small field or with Esc.

Figure 50<!--abb:mass-was-fehlt--> shows on the left the top of the sketch palette. In the line **Status** is the small field with the number 4, framed in orange. On the right stands the open list. The sketch has an arc and an ellipse that still lack dimensions. The list names four entries: Radius free, Arc length free, Major radius free and Minor radius free.

![The field with the number of open items (left) and the opened list “What is still missing” (right)](bilder/mass-was-fehlt.png)

The list is closed at first in every session and never opens by itself. It shows at most four entries. If there are more, “and *n* more” stands below.

If only the position is still free, this stands at the very top: “Shape and size are fully determined, only the position is still free.” If everything is defined, it says: “Nothing is free any more: all shapes are fully determined.”

These are the entries and what they mean:

| Keyword | What is still free | How you fix it |
|---|---|---|
| **Position free** | The element can still be moved, in both directions. | Fix a point with **Fix**, put it on the origin or dimension its distance from the origin. |
| **Position free** (one direction) | The element can still be moved in one direction. | Fix a point with **Fix**, put it on an axis or dimension another distance from the origin. |
| **Rotation free** | The element can still be turned. | Make a line horizontal or vertical or dimension an angle. For an arc: fix an end point with **Fix** or join it to another element. For an ellipse: the same with the end of the major axis. |
| **Width free** | The width of a rectangle is not set. | Dimension a horizontal side. |
| **Height free** | The height of a rectangle is not set. | Dimension a vertical side. |
| **Side length free** | A side has no fixed length. | Dimension the length of a side. |
| **Length free** | The length of a line is not set. | Dimension the length. |
| **Angle free** | The direction of a line or of the major axis of an ellipse is still free. | Dimension an angle or make the line horizontal or vertical. For an ellipse: fix the end of the major axis with **Fix** or join it to another element. |
| **Diameter free** | A circle has no fixed diameter. | Dimension the diameter. |
| **Radius free** | An arc has no fixed radius. | Dimension the radius. |
| **Major radius free** | The major radius of an ellipse or elliptical arc is not set. | Dimension the major radius. |
| **Minor radius free** | The minor radius of an ellipse or elliptical arc is not set. | Dimension the minor radius. |
| **Arc length free** | The length of an arc is not set. | Dimension the arc length or fix an end point of the arc. |
| **Arc position free** | An arc can still turn along its circle. | Fix an end point of the arc or join it to another element. |
| **Length free** (elliptical arc) | It is not set how far an elliptical arc reaches round the ellipse. | Join its start and end to other elements or fix them. |
| **Position free** (elliptical arc) | An elliptical arc can still be moved along its ellipse. | Fix an end point or join it to another element. |
| **Point free** | A point can still be moved against the rest. | Dimension it or fix it with a constraint. |
| **Points free** | Points of a spline or a conic can still be moved. The entry says how many, or for a conic which ones (start point, apex, end point). | Fix the points with **Fix**, dimension them or pin them down with a constraint. |
| **Shape free** | The shape of a spline is not fixed yet although all its points are. | Fix the tangent at one end or fix a point. |
| **Position free** (text) | A text can still be moved. | Fix the start of the baseline with **Fix**, put it on the origin or dimension its distance from the origin. |
| **Rotation free** (text) | A text can still be turned. | Fix the end of the baseline with **Fix**, join it to another element or dimension its distance. |
| **Centre free** | The centre of a circle, arc or ellipse can still be moved. | Dimension its distance from a line or a point. |

If it concerns circles and arcs at the same time, the entry reads **Radius free**. You can then dimension the radius or the diameter of one of them.

> [!TIP]
> The shortest way to a fully defined sketch: draw the shape so that one point lies on the origin, and then set the dimensions. The entry **Position free** then disappears by itself.

## 5.8 Recognising contradictions

A **contradiction** arises when two requirements cannot hold at the same time. An example: a rectangle is 60 mm wide, but its upper line is supposed to be 50 mm long. HalfCube **never** accepts such a change. The sketch stays as it was, and a message names the reason.

**A dimension that contradicts the sketch**

1. In a value field you type a value that contradicts the sketch. The palette shows **Over-defined**.
2. You press **Enter**. The message **Dimension contradicts the sketch** opens (see Figure 51<!--abb:mass-widerspruch-->).
3. The message names the dimension. If the dimensions and constraints that contradict it can be told, it names them too, for example “Contradicts: …”. It has two buttons:
   - **Add as reference dimension:** The sketch only displays the measured value, in brackets. The dimension fixes nothing (see section 5.4).
   - **Cancel:** The sketch stays as it is.

![A dimension that contradicts the sketch is not applied](bilder/mass-widerspruch.png)

You can also press **Esc** instead. Then the old value comes back and no message appears.

**A constraint that contradicts the sketch**

An example: both end points of a sloping line are fixed with **Fix**. You want to make the line horizontal with **Horizontal**. This does not work, because the end points must not move.

1. You choose **Horizontal** and click the line.
2. The message **Constraint not applied** opens (see Figure 52<!--abb:skizze-abhaengigkeit-abgelehnt-->).
3. The message names the constraints involved, here the two fixings of the same line. It appears once, with “(2×)” after it: “Fixed: Line 1 (2×)”. It has the button **Close**. The sketch stays as it was.

![A constraint that contradicts the sketch is not applied, and the ones involved are named](bilder/skizze-abhaengigkeit-abgelehnt.png)

**Other changes that are not possible**

For these changes too the sketch stays unchanged, and a message names the reason. It only has the button **Close**:

| Title of the message | When |
|---|---|
| Line not applied | The line contradicts the sketch. |
| Rectangle not applied | The rectangle contradicts the sketch. |
| Circle not applied | The circle contradicts the sketch. |
| Centre line, Arc, Polygon, Slot, Ellipse, Spline, Conic, Point or Text not applied | The new element contradicts the sketch. |
| Pattern not applied or Cannot mirror | The pattern or the mirror contradicts the sketch. |
| Constraint not applied | The constraint contradicts the sketch or fixes what is already fixed. |
| Cannot delete | The deletion could not be carried out. |
| Cannot move | The move could not be calculated, or dimensions and constraints hold the selection. The sketch is back as it was. |
| Trim, Extend, Break, Fillet, Chamfer, Blend curve, Scale not possible, Offset not made or Pattern not changed | A tool of the group **Modify** refuses the change (see section 6.12). |
| The engine did not solve the sketch | The engine did not answer (crash, restart or timeout). Try again. |
| This change is not possible | Another reason, which the message names. |

For most refusals the reason stands after “This change is not possible:”. The reasons for the individual tools are in sections 4.15 to 4.27 and in chapter 6.

**How you read a message:**

- At the top are the title and an **error code**, for example “HC-SKETCH-CONFLICTING”.
- The text below says in one sentence what is going on. For a contradiction it reads: “Constraints and dimensions of the sketch contradict each other. Involved, among others: …”
- The **details** name the elements involved by the names you know from the sketch, for example “Rectangle 1”, “d3 · 40 mm” or “Fixed: Line 1”. If the same name comes more than once, it appears once with the number, for example “Fixed: Line 1 (2×)” for the two fixed ends of one line. “Contradicts:” names the constraints and dimensions that cannot hold together with the new one. “Already determined by:” names the ones that already fix the same thing. For this HalfCube looks for the smallest group that makes up the conflict. The new constraint itself is called “this constraint”. With a very large sketch the search takes too long and stops after one second. Then only what the engine itself reported stands there.
- With **Copy** you put the whole message on the clipboard, for example for an error report. The copy also holds the engine's own English sentence, which the dialog itself does not show.

**What you can do:** Delete one of the dimensions or constraints named. Or add the new value as a reference dimension. A general explanation of the messages is in section 21.1.

## 5.9 Closed areas and regions

A row of lines that closes into a ring is a **closed area**. A circle is one too. From such an area you make a body with **Extrude** (see section 9.2).

**Regions:** Where curves cross or touch, they split the area at those points into separate **regions**. Each region can be extruded on its own. An example: a circle that cuts a side of a rectangle divides the drawing into three regions (see Figure 53<!--abb:mass-bereiche-->). In the program and in the other chapters a region is called an **area**.

![Closed, fully defined regions: inner band on the left, full fill on the right](bilder/mass-bereiche.png)

HalfCube highlights closed areas in the sketch. The checkbox **Profile** in the sketch palette shows and hides the highlight (see section 5.6):

- An area whose outline is **fully defined** gets the colour of the defined state, green at the start (blue in the light colour theme **Colour-safe**, see section 16.11).
- A closed area in which something can still move gets the same highlight in the tone of the under-defined lines (muted red). It can still be extruded.
- An open chain of lines gets no highlight.
- Holes: a hole is the outline of the area inside it, and that area is a region of its own. A hole that is still movable does not take the highlight away from the area outside.
- Arcs, polygons, slots, ellipses, splines, conics and the letters of a text make regions too. A letter is a region, a hole in it (like in the “o”) is another one. A line that runs through a letter splits it. Construction lines and centre lines make no regions (see section 4.28). You do not see the highlight under the pointer in the open sketch but in the finished sketch (see section 12.4 and Figure 54<!--abb:skizze-text-bereiche-->).

![A text as areas (finished sketch, seen from above): the pointer stands on the “o”, its ring is highlighted, the hole in it is an area of its own](bilder/skizze-text-bereiche.png)

What the highlight shows and which colour it has, you set in the settings, in the tab **Sketch** (see section 16.11). The settings apply to sketching as soon as a sketch is open.

| Setting | Choices | Default |
|---|---|---|
| **Highlight of closed areas** | **Inner band**: a narrow strip inside the outline. **Full area**: the whole area, filled in a restrained way. | Inner band |
| **Colour for fully constrained** | **Green** or **Blue** | Green; blue in the light colour theme **Colour-safe** |

A region in a visible sketch can also be chosen outside the command **Extrude** (see section 12.4). In the command **Extrude** it is called, for example, “Area 1 · Sketch2”. That is the number of the region and the name of the sketch.

## 5.10 Formulas instead of fixed numbers

**Your goal:** One dimension should follow another, for example always be half as long. For that you type a **formula** instead of a fixed number. A formula is a calculation that HalfCube works out for you. When a value that the formula uses changes, HalfCube recalculates everything that depends on it. That is **one** step for undo.

**Where you can type a formula:**

- in the value field of a dimension (see section 5.2),
- in the fields while drawing: **Length**, **Angle**, **Width**, **Height** and **Diameter** (see section 4.5),
- in the field **Distance** of the dialog **Extrude**, with “Symmetric” in the field **Total thickness** (see section 9.4),
- in the fields for a **count**: places of a pattern in a sketch, sides of a polygon and copies of a pattern of bodies (see “A count as a formula” below).

A number such as “40 mm” is not a formula. HalfCube then stores only the number, as before. HalfCube remembers a formula with its text. When you open the field again later, the formula stands in it.

**What the field looks like:**

- In the value field of a dimension and in the dialog **Extrude**, the field shows the result in small type behind the formula, for example “= 20 mm”.
- If the text is not a valid formula, the field turns red. A message under the field names the reason. Enter does nothing until the formula is right. An example of an unfinished formula is “d0 / ”: the message says “The formula is incomplete: a value is missing.”

Figure 55<!--abb:mass-formel--> shows both side by side: on the left the formula “d0 / 2” with its result, on the right the unfinished formula “d0 / ” with its message.

![Left the formula d0 / 2 with the result “= 20 mm”, right an unfinished formula with its message](bilder/mass-formel.png)

**Example:** Suppose the width of your rectangle has the name d0 and is 40 mm. The height is called d1.

1. Double-click the number of the height.
2. Type `d0 / 2`. The field shows “= 20 mm”.
3. Press **Enter**. The height is 20 mm.
4. Change the width d0 to 60 mm. The height changes by itself to 30 mm. Both together are one step for undo.

### Names in formulas

A formula contains the names of values that HalfCube knows:

- **Dimensions:** Every dimension that determines something has a name such as “d0”, “d1” or “d3” (see section 5.2). You can use the name of any such dimension in any sketch of the document. A **reference dimension** has no name in formulas, because it determines nothing.
- **Parameters:** A parameter is a named value of the document, for example “Width”. Its name counts in formulas like the name of a dimension. You make parameters in the window **Change parameters** (see chapter 7). Without parameters of your own you use the names of dimensions.

Upper and lower case do not matter in names: “D0” and “d0” mean the same. If HalfCube does not know a name, the field says: ““d9” is neither a parameter nor a dimension.”

### Calculating

| Sign | Meaning | Example |
|---|---|---|
| `+`  `-`  `*`  `/` | plus, minus, times, divided by | `2 * d0 + 5 mm` |
| `^` | to the power of (the exponent must be a number) | `2 ^ 3` gives 8 |
| `(` `)` | brackets | `(d0 + d1) / 2` |

Multiplication and division come before addition and subtraction, as at school. Instead of `*` and `/` you may also write `×`, `·` and `÷`. **You must not leave out the multiplication sign:** “2 d0” does not work; write `2 * d0`. HalfCube then reports that the unit “d0” is unknown.

**Functions:**

| Function | What it does | Example |
|---|---|---|
| `sin`, `cos`, `tan` | sine, cosine, tangent of an angle | `sin(30°)` gives 0.5 |
| `asin`, `acos`, `atan` | the inverse of those, gives an angle | `atan(1)` gives 45° |
| `sqrt` | square root | `sqrt(d0 * d1)` |
| `abs` | absolute value (without sign) | `abs(-5 mm)` gives 5 mm |
| `min`, `max` | the smallest and the largest of at least two values of the same kind | `max(d0; 50 mm)` |
| `round`, `floor`, `ceil` | round, round down and round up to a whole number. A length is rounded in the unit of the document, an angle in degrees. | `round(d0 / 3)` gives 13 mm |
| `pi` | the number pi (no function, written without brackets) | `pi * 10 mm` gives 31.416 mm |

> [!WARNING]
> **Without a unit, sin, cos and tan calculate in radians.** “sin(30)” is the sine of 30 radians and gives −0.988. For 30 degrees write “sin(30°)”. A radian is the angle unit “rad”: a full circle is 2π rad.

Separate several values in a function with a **semicolon**: `max(1; 5)`. A comma only works with a space after it: `max(1, 5)`. Without a space it counts as a decimal comma: “max(1,5)” is the function max with the one value 1.5. The field then reports that max needs at least two values.

### If-then rules

With `if` a formula takes one value or the other, depending on a condition. A detailed guide with examples is in section 7.12. Here is the short version:

`if(condition; value if true; value if not)`

**Example:** A shelf should have two columns from a width of 200 mm, otherwise one. The parameter is called “Width”. The formula is `if(Width >= 200 mm; 2; 1)`.

You separate the three parts with a semicolon. The words `if`, `and`, `or` and `not` are the same in every language of HalfCube. If you type the German word, the field names the right one.

| Sign | Meaning | Example |
|---|---|---|
| `=`  `<>` | equal, not equal | `if(n = 1; 0 mm; 5 mm)` |
| `<`  `<=` | less, less or equal | `if(Width < 200 mm; 1; 2)` |
| `>`  `>=` | greater, greater or equal | `if(Width >= 200 mm; 2; 1)` |
| `and` | both conditions are true | `if(Width > 200 mm and Depth > 100 mm; 2; 1)` |
| `or` | at least one is true | `if(Width > 200 mm or Depth > 100 mm; 2; 1)` |
| `not` | the condition is not true | `if(not (Width > 200 mm); 1; 2)` |

**Several levels:** A value may itself be another `if`. `if(Width >= 400 mm; 4; if(Width >= 200 mm; 2; 1))` gives 4 from 400 mm, 2 from 200 mm and otherwise 1.

- Both values must be of the same kind, for example two lengths or two numbers. The same holds for the two sides of a comparison.
- Only the chosen value is calculated. `if(n = 0; 0; 10 / n)` therefore works even when n is 0.
- Tiny leftovers of a calculation do not disturb a comparison: 20 cm and 200 mm are equal.
- You join two comparisons with `and`. “100 < Width < 200” does not work; write `Width > 100 mm and Width < 200 mm`.

### A count as a formula

A count field takes every formula that gives a whole number. A wider shelf then gets more compartments by itself.

1. Open **Change parameters** (see chapter 7) and make the parameter “Width” with 100 mm.
2. Draw a compartment and choose **Rectangular pattern**.
3. Type into the field **Count**: `if(Width >= 200 mm; 2; 1)`. Press Enter.
4. Change “Width” to 200 mm. The second compartment appears by itself.

- If the formula gives no whole number, the field says so. With `round`, `floor` or `ceil` you decide how to round, for example `floor(Width / 80 mm)`.
- The formula may give 1. Then there is only the source, and the pattern is kept for later. A polygon has at least 3 sides.
- HalfCube refuses a change that would give too many copies. The same holds if a copy would go whose dimension another formula still needs.
- While you draw, a formula often begins with a letter, and a letter otherwise chooses a tool. So press `=` first. The field opens empty, and every key belongs to it. The hint line above the sketch reminds you of it. If you chose a field with Tab, you do not need the `=`: then the first letter belongs to the field too.
- A formula you typed into the field **Sides** of a polygon is changed later in the window **Change parameters** under **Model**.

**What later steps do:** When copies come or go, the steps that build on the sketch adapt. It makes no difference whether you change the count by hand or through a parameter. Both together are one step for undo.

- A frame you extruded around the compartments keeps its extrusion and gets an opening for every new copy.
- If you extruded **all** copies, the new ones are extruded too. If you chose only some, your choice stays.
- Holes follow the same way: if there is one at every place, every new place gets one as well. At a place that goes, the hole goes.
- If all holes of a step sat only at places that go, HalfCube refuses the change and names the step.

### Units and quantities

- The units are the ones from section 20.4: `mm`, `cm`, `m`, `in` or `"`, `ft` or `'` for lengths and `°`, `deg` or `rad` for angles. A unit stands **directly behind a number**. “(1 + 2) mm” does not work. Write `(1 + 2) * 1 mm`.
- You may mix units: `10 mm + 1 in` gives 35.4 mm.
- A length and an angle cannot be added or subtracted. The field then says, for example, “length + angle is not possible.”
- A number without a unit next to a length counts in the unit of the document. In a document in millimetres, “d0 + 5” means “d0 plus 5 mm”. HalfCube then writes the unit in itself and stores “d0 + 5 mm”. That way the formula keeps its meaning if you change the unit of the document later.
- A number without a unit as a factor stays a number: `2 * 3 mm` gives 6 mm. A length divided by a length gives a number: `d0 / d1`.
- The result must fit the field. A length field needs a length. “d0 * d1” gives an area. The field then says: “Expected: length. The formula gives: area.” With `sqrt(d0 * d1)` it becomes a length again.
- HalfCube reads a result without a unit in a length field in the unit of the document and in an angle field in degrees.
- The limits are the same as for a typed number: lengths up to 500 m, angles up to 3600°. A length, a diameter and a radius must be greater than 0. A formula may have at most 1000 characters.

### When something changes

- **What follows:** When a dimension changes, all formulas that use it follow. That includes the distance of an extrusion. All together is one step for undo.
- **A change that makes a formula impossible:** If the change would make the result of another formula invalid, for example a length of 0, HalfCube refuses it. Everything stays as it was. The message names the formula and the reason. It begins with “The formula … of the dimension d3 in Sketch1 could then no longer be calculated or would give a value that is not allowed.” Instead of “the dimension d3 in Sketch1” it can say “the parameter …” or “the field “Distance” of Extrusion1”. That tells you where the formula is.
- **Deleting:** A dimension that a formula still uses cannot be deleted. In the sketch the message “This change is not possible” (`HC-SKETCH-INVALID`) appears. It says what is needed and by whom, for example: “The dimension d0 in Sketch1 is still in use, by the dimension d5 in Sketch2, the field “Distance” of Extrusion1. Change or remove those formulas first.” If several formulas use it, all are listed, separated by commas. Deleting whole steps is described in section 9.11.
- **Patterns:** If the count, the spacing or the angle of a pattern follows a formula, the copies lie in the right places after every change of a parameter. The source stays where you drew it (see section 4.27).
- **Circular reference:** A value must not depend on itself, not even through other values. If you type a dimension d0 as “d1 * 2” while d1 is already “d0 / 2”, the field turns red and says: “Circular reference: d0 → d1 → d0. A value must not depend on itself.” The formula is not stored.

### When you open a file

When opening, HalfCube calculates every formula again. If the stored number differs from the result of the formula, the formula counts. That can happen if someone edited the file by hand or another version wrote it. The status bar says so briefly:

- “Recalculated on opening: one value now follows its formula.”
- “Recalculated on opening: 3 values now follow their formulas.” (the number says how many values there are)

If you then open a sketch, HalfCube shows it in its calculated state. If a parameter has changed that a dimension or a pattern follows, the points stand in the right places at once.

The file on disk stays as it is until you save. If a formula in a file cannot be calculated at all, HalfCube treats the file as damaged (`HC-FILE-004`, see section 20.8).

### Common messages in formulas

The message appears in red under the field. The table shows the most common ones.

| Message | What it means | What you do |
|---|---|---|
| “d9” is neither a parameter nor a dimension. | The name does not exist. | Check the name. In the sketch, point at the dimension to read its name. |
| The formula is incomplete: a value is missing. | The formula stops in the middle of a calculation, for example after “+”. | Type the missing value. |
| This bracket is never closed. | An opening bracket has no closing bracket. | Close the bracket. |
| “)” does not fit here. | A character stands where it does not belong. | Check the place. The message names the character. |
| length + angle is not possible. | You combine two quantities that do not go together. | Combine only like quantities. |
| Expected: length. The formula gives: area. | The result does not fit the field. | Change the formula, for example with `sqrt`. |
| The unit “…” is unknown. Lengths: mm, cm, m, in ("), ft ('). Angles: °, deg, rad. | A word behind a number is not a unit. This also happens when the multiplication sign is missing. The message names the units HalfCube knows. | Write one of the units named or put in a `*`. |
| The unit “mm” must follow a number directly, for example 10 mm. | A unit stands without a number in front of it. | Put the number directly before the unit. |
| Division by 0 is not possible. | The divisor gives 0. | Change the formula. |
| The bracket after “sin” is missing, for example sin(30°). | A function needs brackets. | Write `sin(…)`. |
| “max” takes at least two values, found: 1. | The function got too few values. Often a comma without a space is the cause. | Separate the values with a semicolon. |
| Write “if” instead of “wenn”. The words of formulas are the same in every language. | You typed the German word. | Use the word named. |
| “if” needs exactly three parts, separated by semicolons … | One part of the rule is missing or too many. | Write the condition, the value and the other value, separated by `;`. |
| A count must be a whole number, the formula gives 2.5. | The formula in a count field gives a fraction. | Round with `round`, `floor` or `ceil`. |
| Circular reference: d0 → d1 → d0. A value must not depend on itself. | Two values depend on each other. | Change one of the two formulas. |
| The result must be greater than 0. / The result must not be 0. | The field allows no value below 0 or equal to 0. | Change the formula. |

# 6 Changing a sketch

You do not have to redraw a finished sketch when something changes. You round corners, shorten or lengthen curves, make copies at an even distance, move parts, or make them larger and smaller. This chapter describes the tools of the group **Modify**. You need drawing (chapter 4) and dimensions and constraints (chapter 5). You change the values of dimensions and formulas in a window of their own (chapter 7).

## 6.1 The group “Modify”

**Your goal:** You are looking for the tool that changes your sketch the way you need.

The tools are in the tab **Sketch**, in the group **Modify**. Three have a button of their own: **Fillet**, **Trim** and **Offset**. All others are in the **group menu**. Click the group name **Modify** with the small arrow (see Figure 56<!--abb:skizze-aendern-menue-->).

![The menu of the group “Modify” in the tab “Sketch”](bilder/skizze-aendern-menue.png)

The menu sorts the tools into families. Lines separate them:

1. **Chamfer (equal legs)**, **Chamfer (distance and angle)** and **Chamfer (two distances)**
2. **Extend** and **Break**
3. **Blend curve**
4. **Move / Copy**, **Scale** and **Edit pattern**
5. **Change parameters**: this opens a window, not a tool (see chapter 7).

The tools have no key of their own.

| Tool | What for | Afterwards |
|---|---|---|
| **Fillet** | Rounds a corner between two curves with an arc (section 6.5). | Selecting |
| **Chamfer** (three kinds) | Cuts off a corner between two lines with a straight chamfer (section 6.6). | Selecting |
| **Trim** | Removes a piece of a curve between two cuts (section 6.2). | stays on |
| **Extend** | Lengthens a line or an arc up to the next curve (section 6.3). | stays on |
| **Break** | Divides a curve at its cuts into pieces of their own (section 6.4). | stays on |
| **Blend curve** | Joins two ends with a smooth curve (section 6.7). | Selecting |
| **Offset** | Makes copies of curves at a fixed distance (section 6.8). | Selecting |
| **Move / Copy** | Moves and turns the selection, or makes a copy (section 6.9). | Selecting |
| **Scale** | Makes the selection larger or smaller (section 6.10). | Selecting |
| **Edit pattern** | Changes a finished pattern (section 6.11). | Selecting |

“Selecting” means: after the change HalfCube goes back to selecting (see section 4.13). The Space bar then starts the tool again (see section 4.4).

**This holds for every tool of the group:**

- **One step for undo.** Every change is exactly one step. With “Ctrl + Z” you take it back completely.
- **Nothing happens silently.** If a change does not work, the sketch stays as it was. A value that does not fit stands in red at the field. A window names the reason when the click itself is refused (see section 6.12).
- **The hint line.** At the top left of the view it says what to do next. With Trim, Extend and Break it also says, before the click, when the click would be refused.
- **What the change takes along is named.** If a change removes dimensions or constraints, the hint line says so after the step, for example “Removed: d0 (Length)”. Each dimension stands with its name and kind, each constraint with its word. The notice goes with the next click or key press.
- **HalfCube protects dimensions with a formula.** A dimension that uses a formula is never removed by itself. If a change would remove it, HalfCube refuses the change and names the dimension: “The dimension d3 is used by formulas and would be gone after this change. Change or remove those formulas first.”
- **What cannot be changed.** The tools change only elements of the sketch itself. **Projected edges** of a body face are fixed (see section 8.3). **Text** cannot be changed with the curve tools. **Copies of a pattern** change only through their source: change the source, the copies follow.
- **Names in the timeline.** A tool that makes or rebuilds curves is a step of the sketch. It is called, for example, “Trim 1”, “Fillet 1”, “Chamfer 1”, “Blend 1”, “Offset 1” or “Copy 1”. Move, Scale and Edit pattern have no step of their own: they change what is there.

**Cancelling:** Right-click and Esc take back what you have not confirmed yet (see section 4.12). With Fillet, Chamfer, Blend curve, Offset, Move, Scale and Edit pattern that means: chosen corners, the curve you clicked, the selection with its base point, typed values or the opened pattern. The tool stays on. A second Esc switches it off. With Trim, Extend and Break there is nothing to take back: right-click does nothing, and Esc switches the tool off.

**Terms in this chapter:**

- A **cut** is a place where a curve is crossed or touched by another curve.
- A **chain** is curves that are joined at their ends, for example the four sides of a rectangle.
- **Tangential** means: two curves meet without a kink and have the same direction there. The arc of a fillet joins the lines this way.
- The **base point** is the point you move, turn or scale from.

> [!NOTE]
> After a change the sketch may have degrees of freedom again. The length dimensions of shortened lines go, and the sketch palette shows it (see section 5.6). A dimension that hangs on a corner point, for example the distance from the origin, stays: HalfCube then keeps the corner point and rounds the corner anyway.

If an extrusion has used an area of this sketch, it can fail after the change. That is the case of section 9.9: you choose the area again there.

## 6.2 Trim

<!--clip:trim-->

**Your goal:** A piece of a curve should go, for example the end of a line that sticks out over another one.

1. Switch on **Trim** (group **Modify**).
2. Point at a piece of a curve. The piece that would go is dashed in red, and there is a gap in the curve (see Figure 57<!--abb:skizze-stutzen-->).
3. Click. The piece disappears and the curve ends at the cut.
4. The tool stays on. Click the next piece, or press Esc.

![Trim: The piece of the line between the vertical line and the circle (1) is marked](bilder/skizze-stutzen.png)

**Which piece goes:** A piece runs from one cut to the next, or from a cut to the end of the curve. If you point close to a point, within about 8 pixels, the nearest curve counts. That way you also hit the short piece at a corner. HalfCube never cuts by itself, for example while drawing. Only your click does.

**What becomes of the curve:**

| Curve | After trimming |
|---|---|
| Line | The line ends at the cut and is tied to the other curve there (constraint **Point on curve**). If a piece from the middle goes, two lines remain. |
| Circle | The circle becomes an arc. It keeps its centre and its dimension. |
| Arc | The arc ends at the cut. |
| Ellipse | The ellipse becomes an elliptical arc. |
| Spline, conic | The remaining piece keeps exactly the old shape. |

**Dimensions and constraints:**

- Radius, diameter and angle stay on the remaining piece.
- Length dimensions of the removed piece go. The hint line says so after the click (see section 6.1).
- Constraints at the end that went go with the point.
- A dimension with a formula that would go prevents the trim. HalfCube names the dimension.
- If you trim the **source of a pattern**, all copies follow (see section 4.27).

**When it does not work:** The hint line gives the reason as soon as you point at the curve.

| Hint or message | Reason |
|---|---|
| No other curve cuts this one, so there is nothing to trim. Choose a piece that borders another curve. | There is no cut. |
| The projected geometry of the face is fixed and cannot be changed. | You chose a projected edge. |
| A text cannot be changed with this tool. | You chose a text. |
| Copies of a pattern cannot be changed. Change the source, the copies follow. | You chose a copy. |
| The fullness of this conic is a formula and would change. Replace the formula with a fixed value. | A conic with a formula for its fullness. |

A click on a refused place opens the message **Trim not possible**.

## 6.3 Extend

**Your goal:** A line, an arc or an elliptical arc should reach the next curve.

1. Switch on **Extend** (menu of the group **Modify**).
2. Point at the end that should get longer. The end nearer to the pointer counts. The preview shows the stretch up to the next curve and marks the point where the end lands (see Figure 58<!--abb:skizze-dehnen-->).
3. Click. The curve gets longer. Its new end lies on the curve it meets and is tied to it.
4. The tool stays on. Click the next end, or press Esc.

![Extend: The end of the line (1) would reach the arc (2)](bilder/skizze-dehnen.png)

A line grows straight on. An arc grows on its circle, an elliptical arc on its ellipse. Here too the length dimensions of the lengthened curve go, and the hint line names them.

**When it does not work:**

| Hint or message | Reason |
|---|---|
| Extended, this end meets no other curve, or the curve has no end to go on. Choose another end. | There is no curve beyond the end, or you chose a circle, an ellipse, a spline or a conic. |

The tool refuses projected edges, text and copies of a pattern like Trim. A click on a refused place opens the message **Extend not possible**.

## 6.4 Break

**Your goal:** A curve should fall apart at its cuts into pieces of their own. You can then dimension, select and delete the pieces one by one.

1. Switch on **Break** (menu of the group **Modify**).
2. Point at a curve. The piece between the two cuts is marked, with small marks at its ends (see Figure 59<!--abb:skizze-unterbrechen-->).
3. Click. HalfCube divides the curve at all its cuts. Nothing goes.
4. The tool stays on.

![Break: The circle is divided at the line, the right piece (1) is marked](bilder/skizze-unterbrechen.png)

The pieces of a line stay in line (constraint **Collinear**). The pieces of an arc keep centre and radius. A circle becomes arcs round the same centre. A spline stays smooth at the cuts. The hint line and the refusals are like those of Trim. HalfCube refuses a curve without a cut: “No other curve cuts this one, so there is nothing to break. Choose a piece that borders another curve.” A click on it opens **Break not possible**.

## 6.5 Fillet

<!--clip:sketch-fillet-->

**Your goal:** A corner should be round instead of sharp.

1. Switch on **Fillet** (group **Modify**).
2. Choose the corner. You have two ways:
   - Click the point where two curves end.
   - Or click the two curves of the corner one after the other. The place of your click says which side of the curve stays.
3. A preview shows the arc. The field **Corner radius** stands at it and starts at 10 mm. Type the radius. Your input replaces the start value (see Figure 60<!--abb:skizze-abrunden-->).
4. If you want several corners, click them too. A click on a chosen corner takes it out again. All chosen corners get the same radius.
5. Under the hint line stands a card **Largest corner radius** with a slider and the line “**max. 40 mm** · Corner 2 limits” (see section 9.32, “Largest value and slider”). HalfCube computes the maximum from the geometry of the chosen corners, without the geometry kernel. A click on **max.** or dragging the slider writes the value into the field **Corner radius**. It is only taken with Enter. With several corners the line names the corner that stops fitting first. Point at it and the view highlights its curves. A corner that cannot be rounded (for example two parallel lines) says “this corner cannot be rounded”.
6. Press Enter, or click into empty space. HalfCube makes a fillet at all chosen corners.

![Fillet: The corner point (1) is chosen, the radius (2) is typed. The pieces that go are dashed in red. At the top left stands the card with the slider and the largest radius](bilder/skizze-abrunden.png)

**What is made:**

- An arc that touches both curves **tangentially**, with a dimension for the radius.
- Several corners get arcs of equal radius. The first dimension counts, the other arcs are equal to it (constraint **Equal**). If you change the dimension later, all fillets change.
- The pieces of the two curves between corner and fillet go. The preview shows them dashed in red.
- If you fillet a rectangle, it stays a closed area. You can still extrude it.

**Dimensions and constraints:**

- The corner point goes if nothing hangs on it. If a dimension, a constraint to other geometry, another curve or a pattern holds it, it stays as an ordinary point on both curves.
- Length dimensions of the shortened curves go. The hint line names them after the step.

**When it does not work:** A radius that does not fit stands in red at the field. Enter and a click then do nothing until the value fits.

| Message | Reason |
|---|---|
| The radius is too large for this corner. Choose a smaller radius. | The corner has not enough room for the arc. |
| The two curves touch tangentially there already, so this corner has nothing to round. | The curves already join without a kink. |
| These two curves make no corner to round or chamfer. Choose two different curves whose ends meet or whose extensions cross at their ends. Trim curves that cross first; parallel lines, circles and ellipses do not work. | The curves do not meet in a corner. Trim crossing curves first (section 6.2). |

A circle, an ellipse and a closed spline have no corner. A gap between two curves is allowed if their extensions meet. The extension works for lines, arcs and elliptical arcs, not for splines and conics. The message if you click anyway is called **Fillet not possible**.

## 6.6 Chamfers

**Your goal:** A corner between two lines should be cut off with a straight edge. There are three kinds of **chamfer**. They differ in the values you give. The lengths are measured from the corner point along each leg. A **leg** is one of the two lines of the corner.

The steps they share:

1. Choose the kind in the menu of the group **Modify**: **Chamfer (equal legs)**, **Chamfer (distance and angle)** or **Chamfer (two distances)**.
2. Choose the corner as with Fillet (section 6.5). With **distance and angle** and with **two distances** the order counts: click first the line the first distance applies to, then the second line of the corner. If you click the corner point, the line that was drawn first counts as the first.
3. Type the values. With **Tab** you go to the next field.
4. Press Enter, or click into empty space.

| Kind | Fields | Default | What applies |
|---|---|---|---|
| **Chamfer (equal legs)** | **Distance** | 10 mm | Both legs are shortened by the same length. |
| **Chamfer (distance and angle)** | **Distance**, with Tab **Angle** | 10 mm and 45° | The distance applies on the first line. The angle is at the end of this leg, between the leg and the chamfer. |
| **Chamfer (two distances)** | **Distance**, with Tab **Distance 2** | 10 mm and 10 mm | Each distance applies on its own line. |

![Chamfer with equal legs: The field (1) stands at the leg](bilder/skizze-fase-gleich.png)

![Chamfer with distance and angle: Distance (1) and angle (2)](bilder/skizze-fase-abstand-winkel.png)

![Chamfer with two distances: The first (1) and the second distance (2)](bilder/skizze-fase-zwei-abstaende.png)

Figure 61<!--abb:skizze-fase-gleich--> to Figure 63<!--abb:skizze-fase-zwei-abstaende--> show the three kinds at the same corner. The fields stand at the legs of the triangle the chamfer cuts off. The angle stands at the end of the first leg.

**What is made and what happens to dimensions:**

- A straight line between the two new ends. The two lines of the corner are shortened.
- The corner point always stays. The distances are dimensions from it. The corner point lies on both lines. If the lines do not meet, HalfCube makes a point where their extensions cross.
- With **equal legs** the dimension of the second leg is a formula on the dimension of the first. Both follow one value.
- Several corners get the same values. The dimensions of the further corners are formulas on the dimensions of the first.
- Length dimensions of the shortened lines go. The hint line names them.

**When it does not work:**

| Message | Reason |
|---|---|
| A chamfer exists only between two lines. Choose two lines. | You chose an arc or another curve. |
| The chamfer does not fit this corner: a line is too short, or the angle does not lead to the second line. Choose smaller values or another angle. | The values do not fit the lines. The field shows it while you type. |

The message after a click is called **Chamfer not possible**. A corner that is none, HalfCube refuses with the same sentence as with Fillet.

## 6.7 Blend curve

**Your goal:** Two ends should be joined by a smooth curve that runs into both without a kink.

1. Switch on **Blend curve** (menu of the group **Modify**).
2. Click the first curve near the end that is to be joined. If the other end is meant, click nearer to that. The end your click is nearer to is marked.
3. Move the pointer to the second curve. The preview already shows the blend curve (see Figure 64<!--abb:skizze-verschmelzkurve-->).
4. Click the second curve near its end. The curve is made at once.

![Blend curve: The first end (1) is chosen, the second (2) is under the pointer. The preview shows the curve](bilder/skizze-verschmelzkurve.png)

There is nothing to type. The shape results from the directions of the two curves at their ends and from their distance.

**What is made:**

- A **spline with control points** that joins both ends tangentially (see section 4.22). It has the same direction as the two curves. The curvature is not the same.
- The first and the last control point are the two ends themselves. The two control points between them lie on the tangents.
- **Two degrees of freedom remain.** How far the two inner control points lie along the tangents is free. The sketch palette shows it as “Under-defined”. That is intended.

**When it does not work:**

| Message | Reason |
|---|---|
| A blend curve joins the ends of two open curves. Circles, ellipses and closed splines have no ends. | You chose a closed curve. An end that another curve uses already is no free end either. |
| A blend curve joins two different curves. Pick the ends of two curves. | You chose two ends of the same curve. |
| The points must be in different places. Choose or place points that do not fall on each other. | The two ends lie at the same place. |

The message after the click is called **Blend curve not possible**. Esc and right-click take back the first click.

## 6.8 Offset

<!--clip:offset-->

**Your goal:** You want a copy of a curve or a chain at a fixed distance, for example a wall round an outline.

1. Switch on **Offset** (group **Modify**).
2. Point at a curve. The whole chain that hangs on it lights up. Click the curve (see Figure 65<!--abb:skizze-versatz-->).
3. Move the pointer to the side where the copy should lie. The field **Distance** stands at the geometry and starts at 10 mm. The copy follows the pointer.
4. Type the distance. Your input replaces the start value. The copy follows while you type.
5. Press Enter, or click. HalfCube makes the copy.

![Offset of a rectangle: The distance (1) is typed. The checkbox “Whole chain” stands under the hint line](bilder/skizze-versatz.png)

**The checkbox “Whole chain”:** While the tool is on, a small card with the checkbox **Whole chain** stands under the hint line.

| Setting | Effect | Default |
|---|---|---|
| **Whole chain** on | HalfCube offsets the curve you clicked together with all curves that hang on it. | on |
| **Whole chain** off | HalfCube offsets only the curve you clicked. | |

If you hold the **Shift** key while pointing and clicking, the setting counts the other way round for that click.

**What is made:**

- New curves. The source stays as it is.
- With **lines, arcs and circles** one single dimension **Offset** for all copies. The copies share their corners. The copy of an arc or circle has the same centre as its source. At outside corners the copies run together to a point, at inside corners they are cut off.
- The dimension is an ordinary dimension. Change it with a double-click on the number (see section 5.2). All copies move with it. It shows a small symbol beside the number. The link works in both directions: if you drag the copy, the source can move.
- If you later change the number of the dimension so that a copy would turn inside out, HalfCube refuses. An example is 6 mm to the inside for a slot whose round ends have a radius of 5 mm. The message then offers no reference dimension.

**Ellipse, spline and conic:** These curves cannot be kept at a fixed distance. If the chain holds one of them, the hint line says so before you click: “The chain holds an ellipse, a spline or a conic: the offset becomes a fixed approximation that is not linked to its source. A spline with a corner, or a very long spline, cannot be offset.” Then:

- The copy of these curves is a spline that differs from the true offset by at most 0.001 mm. The copy of a closed spline is closed again.
- All copies of the chain are **fixed**. There is no dimension **Offset**. If the source changes, the copy does not follow.
- After the click the hint line says: “The copy is a fixed approximation and is not linked to its source: if the source changes, it does not follow.”
- Where such a copy meets its neighbour at a sharp corner, the copies do not join. The hint line then also says: “Contour not closed: at a corner next to an approximated curve the copies do not meet.”

**When it does not work:** A distance that would turn a curve inside out or make it vanish stands in red at the field. If HalfCube knows the largest fitting distance, the message names it, for example: “The offset is too large: on this side the curve bends so tightly that the copy would turn inside out. Choose a distance below 4.9 mm.” Otherwise it reads: “The offset is too large: a curve would turn inside out or vanish. Choose a smaller distance.” An example is a slot that you offset inwards by more than the radius of its round ends. Enter and a click then do nothing. If an approximation does not become accurate enough, HalfCube refuses with the message **Offset not made**: “The offset of this curve cannot be worked out accurately enough. Choose another distance or another curve.”

Text and copies of a pattern cannot be offset. The click on them opens the same message. A projected arc can be offset like a projected line or circle: the copy gets a centre of its own at the same place, and the dimension **Offset** holds it at the distance. A projected ellipse or spline cannot be offset.

## 6.9 Move and copy

**Your goal:** You want to bring parts of the sketch to another place, turn them, or make them once more next to them.

1. First choose what should change. These can be points, curves, text and whole patterns. Choose beforehand in selecting (see section 4.13). Or start the tool and click the elements. A second click takes an element out again. A click into empty space ends the choice.
2. Switch on **Move / Copy** (menu of the group **Modify**). A selection made beforehand stays.
3. Click the base point. You move and turn from it.
4. Point out the shift with the mouse, or type values (see Figure 66<!--abb:skizze-verschieben-->). With **Tab** you change between the fields.
5. Click, or press Enter.

![Move with copy: Shift (1), direction (2) and turn (3). The checkbox “Make a copy” is ticked](bilder/skizze-verschieben.png)

| Field | Meaning | Start |
|---|---|---|
| **Shift** | Length of the way from the base point | 10 mm while the pointer rests on the base point |
| **Direction** | Direction of the way, measured like the angle of a line (see section 4.6) | 0° |
| **Turn** | Turn of the selection about the base point, in degrees | 0° |

First it is turned about the base point, then shifted. The preview shows where the selection lands.

**The checkbox “Make a copy”:** It stands under the hint line while the tool is on.

| Setting | Effect | Default |
|---|---|---|
| **Make a copy** off | The selection itself is moved. | off |
| **Make a copy** on | The selection stays and a copy is made at the new place. | |

**Moving:**

- Dimensions and constraints to the rest of the sketch stay. HalfCube switches nothing off.
- If the selection cannot reach its target because of them, HalfCube refuses the move. The message **Cannot move** lists what holds the selection, with the names from the sketch: “The selection cannot be changed that way. It is held in place by: d3 · 60 mm; Vertical: Rectangle 1. Delete or change what holds it, or make a dimension a reference dimension.”
- A copy of a pattern cannot be moved alone. Move the source. Projected edges are fixed.
- Moving has no step of its own in the timeline. A change without shift and without turn makes no undo step.
- The copies of a whole pattern follow their source.

**Copying:**

- New points and curves of the same kind are made. The step is called “Copy 1”.
- The copy takes along dimensions and constraints whose references all belong to the copy and that still hold there. A line that you turn by 30° is no longer horizontal. That constraint stays with the source. Reference dimensions go along too.
- A dimension keeps its value and its formula. If the formula names a dimension that is copied too, the copy names its copy. Every other formula names the same as at the source.
- A whole pattern is copied as a new pattern. A single copy of a pattern and a projected edge are copied as ordinary elements.
- HalfCube refuses a copy without shift and without turn, it would lie exactly on the source. The message then says “A copy needs a shift or a turn.”
- Without the tool you copy the chosen elements with **Ctrl + C** and paste them with **Ctrl + V** where the pointer points (see section 9.45).

A wrong value in the field, for example a length of 0 or a text, stands in red at the field.

**Cancelling:** Esc or right-click takes back the base point and the typed values. The chosen elements stay, and you can set a new base point. A choice you are still clicking is dropped. Only a further Esc, when nothing is open any more, switches the tool off (see section 4.12).

## 6.10 Scale

**Your goal:** You want to make parts of the sketch larger or smaller without redrawing them.

1. Choose what should be scaled, as with moving (section 6.9).
2. Switch on **Scale** (menu of the group **Modify**).
3. Click the base point. It stays in its place.
4. Point out the factor with the mouse, or type it (see Figure 67<!--abb:skizze-skalieren-->).
5. Click, or press Enter.

![Scale: The base point (1) stays, the factor (2) is typed](bilder/skizze-skalieren.png)

The **factor** says how many times the selection grows in every direction. 2 doubles it, 0.5 halves it. The field shows a “×”. You type a number without a unit or a formula. The factor must be greater than 0 and starts at 1. With the mouse: the factor is the distance of the pointer from the base point, divided by the distance of the farthest point of the selection. If you point at that point, the factor is 1.

**What is scaled:**

- Points move away from the base point or towards it along rays.
- The radius of a circle is multiplied by the factor.
- A text gets a matching height. HalfCube works out its outlines again.
- With a whole pattern the spacings are scaled.
- The length dimensions, radii and distances of the selection are scaled with it. If other values use the name of such a dimension in their formula, they change with it.

**When it does not work:**

| Message | Reason |
|---|---|
| The dimension d3 depends on a formula that would not change with the scaling. Replace the formula with a fixed value, then scale. | A dimension of the selection has a formula. |
| The selection cannot be changed that way. It is held in place by: … | A dimension or constraint to the rest of the sketch holds the selection (as with moving). |

If the field holds something that is no factor, for example “2x”, the field says so in red and gives an example. Copies of a pattern and projected edges cannot be scaled. The message is called **Cannot scale**.

**Cancelling:** Esc or right-click takes back the base point and the factor. The chosen elements stay. Only a further Esc switches the tool off.

## 6.11 Edit pattern

**Your goal:** A finished pattern should have more or fewer places, another spacing or angle, or single places should be missing.

You know the pattern from section 4.27: sources, places and copies.

1. Switch on **Edit pattern** (menu of the group **Modify**). If you have selected an element of a pattern beforehand, it opens at once.
2. Click an element of the pattern: a source or a copy.
3. The pattern opens with the same fields as when you drew it, filled with the current values (see Figure 68<!--abb:skizze-anordnung-bearbeiten-->). If a value holds a formula, you see it as text.
4. Type new values. With **Tab** you change the field. The preview shows the copies with the new values.
5. If you want to switch a place off or on, click its dot.
6. Press Enter. The change is one step for undo.

![Edit pattern: The count (1) is set to 5, one place (2) is switched off](bilder/skizze-anordnung-bearbeiten.png)

**The fields:**

| Pattern | Fields |
|---|---|
| Rectangular | **Count**, **Spacing**, **Angle**, **Count 2**, **Spacing 2** |
| Circular | **Count**, **Angle** |

The same ranges and limits apply as when drawing (see section 4.27). The field reports too many places.

**The marks of the places:** Every place except the place of the sources shows a small dot. A click on it switches the place off. It then shows a cross, and the copies that would stand there are dashed. Another click switches it on again.

**What happens to the copies:**

- The field **Count** shows the formula if you typed one. If you type a number over it, the count is fixed again.
- Places that stay keep their copies. If spacing or angle change, the copies move to their new place.
- If places go because you reduce the count or switch a place off, their copies go with everything that hangs on them. Deleting follows the rules of section 4.27.
- New or newly switched-on places get new copies.
- The new copies belong to the step of the pattern.
- Later steps follow: an extruded frame gets an opening for every new copy, and holes at all places also come to the new ones (see “What later steps do” in section 5.10).

Esc and right-click discard your changes. The pattern closes, the tool stays on.

HalfCube refuses a change that would copy too many values, or a dimension with a formula that would go with a place that falls away. The message is called **Pattern not changed**.

## 6.12 Messages when changing, at a glance

The message opens when a click or Enter is refused. The sketch stays unchanged. Its title names the tool:

| Title | Tool |
|---|---|
| Trim not possible | Trim |
| Extend not possible | Extend |
| Break not possible | Break |
| Fillet not possible | Fillet |
| Chamfer not possible | all three chamfers |
| Blend curve not possible | Blend curve |
| Offset not made | Offset |
| Cannot move | Move / Copy |
| Cannot scale | Scale |
| Pattern not changed | Edit pattern |

The text below begins with “This change is not possible:” and names the reason. The reasons are with the tools. Two reasons hold for several tools:

| Reason | What you can do |
|---|---|
| The dimension d3 is used by formulas and would be gone after this change. Change or remove those formulas first. | Change the formula that uses the dimension, or remove it. Then the change works (see section 5.10). |
| The selection cannot be changed that way. It is held in place by: … | Delete or change what holds the selection. Or make a dimension a reference dimension (see section 5.4). |

The names in the list are those from the sketch, for example “d3 · 60 mm” for a dimension and “Vertical: Rectangle 1” for a constraint.

# 7 Changing parameters

A **parameter** is a named value of the document, for example “Width”. Dimensions and formulas use it by its name (see section 5.10). If the parameter changes, HalfCube calculates everything again that uses it. The window **Change parameters** shows all these values in one place. You make parameters, change them, rename them, mark them as favourites and write comments on them.

## 7.1 Opening the window

1. Open the group **Modify** (group menu, small arrow under the name). You find it in the tab **Sketch** and in the tab **Body**.
2. Choose **Change parameters**.

The window is narrow and lies over the left of the view. The model stays visible beside it: when the window opens, HalfCube moves the model once into the free part of the view. After that the view no longer moves by itself. You can orbit the model, select something and undo steps while the window is open.

- **Moving:** Drag the window by its title. With the keyboard, choose the grip on the left of the title and press the arrow keys. **Home** puts the window back in its place. HalfCube remembers where it stands.
- **Closing:** with the red cross at the top right, or with Esc in the window.
- **Undo:** Ctrl+Z and Ctrl+Y undo and redo steps inside the window too. If a field holds a text that is not applied yet, the keys work on that text.
- **Other functions:** If you open **Extrude**, for example, the window steps aside. You do not see it then, and it comes back to the same place afterwards, with everything you typed. An open sketch does not disturb it; it stays.

While a function such as **Extrude** is open, the entry in the menu is grey. The hint gives the reason: “Confirm or cancel the open function first.”

## 7.2 How the window is built

Figure 69<!--abb:parameter-aendern--> shows the window with an example.

![The window “Change parameters”: adding a parameter (1), the dimension “d0” of the sketch follows the parameter “width” (2), a favourite with its star (3), the number of uses in the tab “Used by” (4)](bilder/parameter-aendern.png)

The window has these parts, from top to bottom:

- **The filter bar** with the views **All**, **Favourites**, **User** and **Model**. The number of rows stands behind each name. One click chooses which rows the table shows.
- **The filter field and the buttons:**
  - The **filter field** searches in name, expression, comment and step. The table shows only rows that fit the chosen view and the search text. The cross in the field clears the text.
  - Next to it are five icon buttons: **Add parameter** (the plus, number 1 in the figure), **Copy parameter** and **Delete parameter**, and after a small divider **Import parameters (CSV)** and **Export parameters (CSV)** (see section 7.9). With copying and deleting, the hint names the chosen parameter, for example “Copy parameter width”.
- **The table** with **one** list of all parameters. There are no groups.
- **The chosen row** with two tabs: **Used by** (see section 7.11) and **Comment** (see section 7.5).
- **The message line** (see section 7.8).
- **The footer** with the checkbox **Automatic calculation** and the button **Calculate**. **Calculate** is visible only while **Automatic calculation** is off (see section 7.10).

There are two kinds of parameters:

| Kind | Content |
|---|---|
| **User parameters** | Parameters that you made yourself. They stand at the top of the table. |
| **Model parameters** | Values from the steps of the model, for example a dimension of a sketch or the distance of an extrusion. The step stands in front of the name, for example “Sketch1 › d0”. |

The columns, from left to right:

| Column | Content |
|---|---|
| **Star** | Marks a user parameter as a favourite (see section 7.5). |
| **Name** | The name of the parameter. With a model parameter this is the step and the name of the value in it, for example “Sketch1 › d0”. |
| **Expression** | What you type: a number with a unit or a formula. |
| **Value** | The calculated value. You cannot type it. Its unit stands behind it, for example mm. |

A field looks like plain text. It gets a frame only when you move the mouse over it or click into it. A text that is wider than its field ends with “…”. The whole text then stands in a hint when you point at it.

**Choosing a row:** Click a row. It gets a coloured background and a narrow stripe on the left. **Copy parameter** and **Delete parameter** act on the chosen row. Both work only with a user parameter. If no row or a model parameter is chosen, they are grey. The hint gives the reason, for example “Choose a user parameter first to delete it”.

**When no row fits:** If the table shows no row, it says why:

- You typed a search text: “No parameter matches "…" in the view "…".”
- There are no user parameters: “No user parameters yet. Make the first one with "Add parameter".”
- There are no favourites: “No favourites yet. Mark a user parameter with the star.”
- There are no model values: “No dimensions or formulas in the steps yet. They appear here as soon as there are some.”

Next to the text stands **Reset the filter** as soon as you have typed a search text or chosen a view other than **All**. One click on it chooses **All** again and clears the search text.

## 7.3 Making a user parameter

**Your goal:** You want a value with a name that several dimensions use.

1. Click the plus (**Add parameter**). A new row appears after the user parameters. The cursor is already in the field **Name**.
2. Type the **name**.
3. Choose the **unit**: the length unit of the document, for example mm, or ° or **No.** (number). **No.** is for values without a unit, for example a number of columns. Without this choice “2” becomes the length 2 mm. If you type a number with ° in the next step, HalfCube chooses the angle by itself. A number without a unit counts in the unit of the document.
4. Type the **expression**: a number, a number with a unit (for example “60 mm”) or a formula.
5. Press Enter. Or click the tick.

With Esc or with the cross next to it you discard the new parameter. The tick stays grey until name and expression are right. As long as the new row is open, **Add parameter** is grey: there is only ever one new row. This row has no field for a comment. You write it afterwards (see section 7.5).

The new parameter is chosen afterwards. It is a length, an angle or a number. That stays so: a length does not later become an angle. If the formula gives a number without a unit by itself, for example `if(Width >= 200 mm; 2; 1)`, the parameter becomes a number. Section 7.12 shows with examples how to write such formulas with `if`. Making it is one step for undo.

**Rules for the name:**

- It begins with a letter or an underscore. Then only letters, digits and underscores follow, no spaces.
- It has at most 64 characters.
- Upper and lower case do not count: “Width” and “width” are the same name.
- It must not be taken already. It must not be “d0”, “d1” and so on, because these names are reserved for dimensions. It must not be the name of a unit either, not the name of a function such as “sin” or “max”, not “pi” and none of the words “if”, “and”, “or” and “not”.

If something does not fit, the message under the table gives the reason, for example “The name "width" exists already. Upper and lower case do not count.”

## 7.4 Changing a value

1. Click into the field **Expression** of the row.
2. Type the new number or formula. HalfCube checks the text while you type. The message under the table shows the result of the formula, for example “120 mm”, or the error.
3. Press Enter, or leave the field. HalfCube takes a valid text as **one** step for undo. Everything that uses the value is calculated again.

Esc takes the typed text back. A second Esc closes the window. A wrong text stays in the field and is marked in red, and the message gives the reason. The table does not shift: the room for the message is reserved.

## 7.5 Renaming, comment and favourite

This works only with user parameters.

- **Renaming:** Change the name in the column **Name**, and press Enter. All formulas that use the old name use the new one afterwards.
- **Comment:** Choose the row and, below it, the tab **Comment**. Write your note, and press Enter. It has at most 500 characters. While you type, the message under the table counts along, for example “12 of 500 characters”. A comment that is too long is not applied.
- **Favourite:** Click the star at the far left of the row. A favourite has a full, coloured star. In the other rows the star appears only when you point at the row with the mouse or the row is chosen. A second click takes the mark away. The view **Favourites** shows only favourites.

Comment and favourite are saved with the document. They stay after saving and opening. Every change is one step for undo.

## 7.6 Copying or deleting a parameter

**Copying:**

1. Click the row of a user parameter.
2. Click the icon **Copy parameter**.

HalfCube makes a new parameter. It has the same expression and the same kind (length, angle or number). Its name is the old name with a number behind it, the first one that is still free. “Height” becomes “Height_2”, then “Height_3”. Comment and favourite stay with the original. The copy is chosen, and the cursor is in its name. If a search text or the view **Favourites** or **Model** would hide the copy, HalfCube switches to a view in which it can be seen.

**Deleting:**

1. Click the row of a user parameter.
2. Click the icon **Delete parameter**.
3. The parameter disappears.

If a dimension, a field or a formula still uses the parameter, HalfCube refuses to delete it. The message **Cannot delete** names the places that use it. The tab **Used by** shows the same places as a list you can click (see section 7.11). With **Copy** in the message you put their text on the clipboard. Change or remove those places first, then deleting works.

Copying and deleting are one step for undo each.

## 7.7 Model parameters

Model parameters are values that belong to a step: the dimensions of a sketch that determine something, and the values of steps that can hold a formula, for example the distance of an extrusion. The column **Name** gives the step first and then the value in it, for example “Sketch1 › d0”.

- You change the **expression** as with a user parameter. Here too every change is one step for undo.
- **Name**, **Comment**, star, copying and deleting exist only for user parameters.
- A model value may also be a formula that uses a user parameter. In Figure 69<!--abb:parameter-aendern--> the dimension “d0” of “Sketch1” is the formula “width”.

**If a sketch is open:** The sketch is yours until you finish it. Its dimensions can only be read in the window. The field **Expression** is then grey. If you point at it, the hint says: “The sketch is open: change the dimension in the sketch.” The message line says: “A sketch is open. Change its dimensions in the sketch, or finish it first.” You can make and change user parameters while a sketch is open too.

You can see the parameters of a **part from file** (see section 9.61) here, but you cannot change them or use them in your formulas.

## 7.8 Messages in the window

The message line stands under the table. It shows something about the field you are working in: an error, the result of a formula or the whole text of a field. It always has its place, the table never shifts. A longer text runs down in the line, and you can scroll in it. If an error stands there, there is a button **Copy** that puts the text on the clipboard. If you are working in no field, the short help stands there: “Enter applies a change and is one undo step, Esc takes it back. A click on a row chooses it for copying and deleting.” While a sketch is open, the hint about the open sketch stands there instead.

| Title of the message | When |
|---|---|
| Expression cannot be read | The text is no number and no valid formula. |
| Change not possible | A formula would become invalid, for example through a length of 0. |
| Name not possible | The name breaks one of the rules of section 7.3. |
| Comment too long | The comment has more than 500 characters. |
| Cannot delete | A dimension, a field or a formula still uses the parameter. |
| Place cannot be shown | A jump from the tab **Used by** did not work, for example because a command is still open or changes are waiting for **Calculate** (see section 7.11). |
| Change failed | The change could not be applied. The message gives the reason. |
| Parameter is gone | The parameter no longer exists, for example because you undid a change. |
| Export failed / Import failed | The file could not be written or read. The message gives the error code and the reason. |
| File cannot be read | The file is no parameter table (see section 7.9). |

## 7.9 Exporting and importing parameters as a CSV file

A **CSV file** is a plain text file in which the cells of a table are separated by a separator. Excel and other spreadsheet programs open it. With the two buttons to the right of Copy and Delete you bring parameters in from such a file or write them to one. Both exist only in the program, not in the web demo.

**Only user parameters are included.** Model parameters (the dimensions of sketches and the values of steps) belong to their steps: they have no name, no comment and no favourite, and their identifiers change when steps are rebuilt. An import would otherwise silently rewrite dimensions in sketches. So the file does not contain them, and an import does not change them.

**Exporting:**

1. Click **Export parameters (CSV)**. The button is grey as long as there is no user parameter.
2. Choose the folder and the name in the save window. The suggestion is, for example, “Part-Parameters.csv”. If you cancel, nothing happens.
3. Under the table you read “Exported 3 parameters to Part-Parameters.csv.” The document does not change and there is no step for undo.

The file has a head line and one row per user parameter. The columns are **Name**, **Unit**, **Expression**, **Comment** and **Favorite** (yes or no). In German, Spanish, French, Italian and Russian a semicolon separates, in English a comma. The head line is in German if the interface is German, otherwise in English. The file is UTF-8 with a byte order mark so that Excel shows umlauts and the degree sign correctly. If a cell begins with `=`, `+`, `-` or `@`, HalfCube puts an apostrophe in front so that a spreadsheet does not run it as a formula; the import takes it away again. The file may be at most 1 MiB.

**Importing:**

1. Click **Import parameters (CSV)** and choose the file. The button is grey as long as changes that are not calculated yet are waiting (see section 7.10).
2. A window with a **summary** opens. **Nothing has changed yet.** It names the file, the counts (“1 new · 1 changed · 0 unchanged · 2 skipped”) and one line per row of the file with the result **New**, **Change**, **Unchanged** or **Skipped** and the reason. The button **Copy notes** puts the reasons of the skipped rows on the clipboard.
3. Click **Import**. Everything together is **one** step for undo. With **Cancel** everything stays as it was.

This is how HalfCube reads the file:

- The columns are found by the head line, in any order, German or English (Name, Unit/Einheit, Expression/Ausdruck, Comment/Kommentar, Favorite/Favorit). Only **Name** and **Expression** are required. The separator (semicolon, comma or tab), quotation marks, line breaks inside cells and an Excel `sep=` line are recognised. A file that Excel saved as plain “CSV” without UTF-8 is read as Windows text.
- A name that exists already (case does not count) is **changed**, but only in the columns the file has; its name and kind (length, angle or number) stay. A new name is **added**. If a name appears twice in the file, the first row counts.
- The column **Unit** decides whether a new parameter is a length (mm, cm, m, in, ft), an angle (°) or a number without a unit (“number”). If **Expression** holds only a number, it gets the unit of the column.
- A row is **skipped** if the name is missing or invalid, the unit is unknown, the parameter would get another kind (for example a length would become an angle), the expression cannot be read or is refused, the comment has more than 500 characters, a new parameter has no expression, or the cell **Favorite** means neither yes nor no. A skipped row never stops the others.
- The order of the rows does not matter: a row may use a parameter that stands further down. Rows that would use each other (a loop) are skipped with the reason.
- More than 1000 rows and files over 1 MiB are refused. A file without the columns **Name** and **Expression**, or with a quotation mark that is never closed, is reported under the table (“File cannot be read”) with what was found.

## 7.10 Automatic calculation and Calculate

The checkbox **Automatic calculation** is at the very bottom left of the window and is **on**. Every change then applies at once and is one step for undo, as described in sections 7.4 to 7.7.

If you switch it **off**, the **expressions** are only **queued**:

1. Type an expression and confirm with Enter. The field gets a thin frame. In the column **Value** you see the old value struck out, an arrow and the value that would result, also for rows that follow the parameter. The model does not change yet.
2. At the bottom it says “2 changes not calculated yet.” The button **Calculate** is now blue.
3. Click **Calculate**. All queued changes apply together as **one** step for undo. If one fails, even only together with the others (two formulas that would use each other), nothing changes. The field concerned is red and the message line names the row and the reason.

A text is checked while you type as usual; a text that cannot be read does not enter the list. In a field, Esc first takes back the typed text and then a queued text from the list. Names, comments, favourites, adding, copying and deleting apply at once even with the calculation off. While changes are waiting, the import is grey.

If you switch **Automatic calculation** on again while something is waiting, it is calculated; if that fails, the checkbox stays off and the message line says why. The state of the checkbox stays as you left it when the window is closed and opened again.

**Closing with waiting changes:** If you click the cross or press Esc (not inside a field) while something is waiting, a window of our own asks “Changes not calculated yet”. You have three answers: **Calculate and close**, **Discard and close** (the changes are lost, the model stays as it is) and **Back** (Esc), the window stays open.

## 7.11 Where a value is used

**Your goal:** You want to know what changes when you change a parameter, or why you cannot delete it.

Choose the tab **Used by** under the table. It belongs to the chosen row. If no row is chosen, a hint stands there.

**A user parameter is chosen.** At the top, the tab shows its name and its expression. Below that stands the number of **uses**, for example “4 uses”, and behind it what they consist of: “2 dimensions, 2 formulas · plus 3 indirect”. Only the **direct** uses are counted, that is exactly the places that prevent deleting. Below that, each use has a button showing

- the place: “Dimension d5 in Sketch1”, “Field “Distance” of Extrusion1” or “Parameter “Inner”” (the formula of another parameter),
- the formula, with the chosen name **marked**: bold and in the colour of the selection, pulled a little toward the text colour so that it stays easy to read in every colour scheme, light and dark,
- the calculated value.

After that, indented and grouped by formula, come the **indirect** uses: “Indirect, through “Inner”” means that a dimension uses the parameter “Inner” and “Inner” in turn uses the chosen parameter. The tab shows these places so you can see what moves with it in the end. They do not count for deleting, because the parameter in between already prevents it.

If nothing uses the parameter, “Not used anywhere” stands there, with the sentence that it can be deleted without consequences.

**A model value is chosen** (for example “d3” of “Sketch1”). The tab first shows where this value is used, as above. Below it stands the reverse direction: “Uses 2 parameters”, with one button for each parameter its formula names. A click on it chooses that parameter's row in the table.

**A click on a place** goes one of two ways:

- **Dimension or field:** The window closes and HalfCube shows the place. For a dimension, the sketch opens and the dimension is chosen. If the same sketch is already open, HalfCube chooses the dimension there. If another sketch is open, HalfCube ends it first. For a field, HalfCube chooses the step in the timeline. Afterwards the button **Back to “Change parameters”** stands over the view, with the name of the row. A click on it opens the window again with the same row chosen. The cross next to it hides the button. If you open the window in another way, it disappears as well.
- **Formula of another parameter:** The window stays open, and the table chooses that parameter's row and lights it up briefly. If the chosen view or the search text hides that row, HalfCube resets the filter.

If a jump does not work, the message line says why, for example “A command is still open” or “There are changes that are not calculated yet” (see section 7.10). If you change or delete a place, rename a parameter or undo something, the list is right again at once.
## 7.12 If-then in formulas with “if”

**Your goal:** A part should follow its size. A narrow shelf has one compartment, a wide one has three. A short lid needs two screws, a long one four. You get this with `if` in a formula. This section explains it from the ground up. After that you build a shelf step by step and see five more examples to copy. You need no programming skills.

You should know how to make a parameter (see section 7.3) and what a pattern is (see section 4.27). Section 5.10 explains what a formula is. All numbers in the examples are example values. Use your own.

### What “if” does

“If” asks a question that can only be answered with yes or no. For yes the formula takes one value, for no the other. In everyday speech you say the same thing like this: “If it rains, I take the umbrella, otherwise not.”

HalfCube asks the question again after every change. When a value that the question uses changes, you get the matching answer by itself. You do not have to switch anything.

### The formula piece by piece

This is what the formula looks like in general:

`if(condition; value if true; value if not)`

An example: a shelf should have two compartments from a width of 200 mm and one otherwise. The formula for this is `if(Width >= 200 mm; 2; 1)`. It has three parts:

| Part | In the example | What it does |
|---|---|---|
| **Condition** | `Width >= 200 mm` | The question. It is a comparison of two values. Here: “Is the width 200 mm or more?” |
| **Value for yes** | `2` | This comes out when the answer is yes. |
| **Value for no** | `1` | This comes out when the answer is no. |

Read aloud, the formula says: “If the width is at least 200 mm, then 2, otherwise 1.”

**What to watch for when typing:**

- You separate the three parts with a **semicolon** (`;`). Always use the semicolon. A comma only works with a space behind it. Without a space HalfCube reads “2,1” as the decimal number 2.1 and says that a part is missing (see “Common mistakes” below).
- You always write the word `if` in English. The same holds for `and`, `or` and `not` (see “Two conditions” below). If you type the word of another language, such as “wenn” or “und”, the field names the right word.
- Upper and lower case do not matter for `if`.
- The bracket is part of it. It opens after `if` and closes after the last value.

**The condition** compares two values. These signs are there for it:

| Sign | Means | Example |
|---|---|---|
| `=` | equal to | `Width = 200 mm` |
| `<>` | not equal to | `Width <> 200 mm` |
| `<` | less than | `Width < 200 mm` |
| `<=` | less than or equal to | `Width <= 200 mm` |
| `>` | greater than | `Width > 200 mm` |
| `>=` | greater than or equal to | `Width >= 200 mm` |

With `<=` and `>=` the equals sign comes **after** the pointed sign. HalfCube does not know “=>”.

**The limit itself.** The difference between `>` and `>=` shows only at exactly the value of the limit. With `>=` the question is true when the width is exactly 200 mm. With `>` it is true only above it:

| Width | `if(Width > 200 mm; 2; 1)` | `if(Width >= 200 mm; 2; 1)` |
|---|---|---|
| 199 mm | 1 | 1 |
| 200 mm | 1 | 2 |
| 201 mm | 2 | 2 |

HalfCube compares cleanly. For a comparison 20 cm and 200 mm are the same.

**Two kinds of values.** The two values after the condition are a **number** without a unit (for example 2 compartments) or a **length** (for example 30 mm). Both values must be of the same kind. A number and a length cannot be mixed. The field then says: “Both values of “if” must be of the same kind: number and length do not go together.”

If you write a number without a unit next to a length, HalfCube reads it in the unit of the document, which is mm for millimetres. HalfCube then adds the unit itself: `if(Width >= 200; 2; 1)` becomes `if(Width >= 200 mm; 2; 1)`. That helps when you forgot the unit. Still, write it yourself. Then the formula is easy to read.

### Where you type the formula

You can type `if` into every field that takes a formula (see section 5.10). Two places are especially useful:

- **In the window Change parameters.** You make a parameter and type the formula into the field **Expression** (see section 7.3). The parameter then has the matching value at every size. Everything that uses it follows by itself. A question you need several times stands there only once. When you edit a long formula, the field grows to the right over the value and the unit, so that you can see the whole text.
- **Straight into a field.** For example into the field **Count** of a pattern. When drawing, a formula often starts with a letter, and a letter otherwise chooses a tool. So press `=` first. The field opens empty, and every key belongs to it. If you chose a field with Tab, you do not need the `=`.

The better way is a parameter with a speaking name, for example “Compartments”. The field then holds only the name. The question stands in one place and can be read and changed there.

### Number or length: the unit of the parameter

When you make a parameter you choose a **unit**: a length such as mm, an angle, or **No.** (number) (see section 7.3).

- If `if` gives a **count**, for example 3 compartments, the parameter should be a **number**. If you type a formula that gives only numbers without a unit, HalfCube chooses **No.** by itself. You do not have to click anything.
- If `if` gives a **length**, for example 45 mm, the parameter is a length.
- If you chose **mm** by hand for a count, the “2” becomes the length 2 mm. A count field then refuses it: “Expected: number. The formula gives: length.”
- **The kind of a parameter cannot be changed later** (see section 7.3). If you chose the wrong unit, make the parameter again. A parameter with the unit **No.** does not take a length. A parameter with the unit **mm**, on the other hand, also takes a “2” without a unit, with no message, and reads it as 2 mm.

### A shelf with compartments by width

**Your goal:** A shelf is a frame with compartments. At a width of 100 mm it has one compartment, at 200 mm two and at 300 mm three. You change only the width, and the compartments, their width and the frame follow.

You build the parameters first, then the sketch, then the body.

**Part 1: The parameters.**

1. Open the window **Change parameters** (see section 7.1).
2. Make these parameters, one after the other (see section 7.3). Copy the names and expressions as they stand in the table:

| Name | Unit | Expression | What the value stands for |
|---|---|---|---|
| `Width` | mm | `100 mm` | the width of the whole shelf |
| `Height` | mm | `100 mm` | the height of the whole shelf |
| `Frame` | mm | `10 mm` | the thickness of the frame around the compartments |
| `Divider` | mm | `5 mm` | the thickness of the wall between two compartments |
| `Compartments` | No. | `if(Width >= 300 mm; 3; if(Width >= 200 mm; 2; 1))` | the number of compartments |
| `CompartmentWidth` | mm | `(Width - 2 * Frame - (Compartments - 1) * Divider) / Compartments` | the width of one compartment |

3. For `Compartments` you do not have to choose the unit. Figure 70<!--abb:if-parameter-neu--> shows the row while you make it: the name (mark 1), the unit **No.** that HalfCube chose by itself (mark 2), and the formula (mark 3).

![Making a parameter with an if formula: name, unit “No.” and expression](bilder/if-parameter-neu.png)

The formula of `CompartmentWidth` works like this: from the space inside, the width minus twice the frame, the dividers come off. There is always one divider fewer than compartments. The rest is shared equally among the compartments.

**Part 2: The sketch.**

1. Make a sketch on the plane **Front (XZ)** (see section 4.1).
2. Draw the outer rectangle: choose **Rectangle** (key R) and click the origin. Move the pointer to the upper right. Press `=` and type `Width`. Press Tab and type `Height`. Press Enter. The sketch is now fully defined.
3. Draw the first compartment: choose **Rectangle** and click anywhere at the lower left inside the big rectangle. Move the pointer to the upper right. Press `=` and type `CompartmentWidth`. Press Tab and type `Height - 2 * Frame`. Press Enter.
4. Fix the position of the compartment. Choose the tool **Dimension** (key D). Click the origin and the lower left corner of the compartment. Click above or below into empty space. This is the horizontal distance. Type `Frame` and press Enter. Set the vertical distance the same way: click both points again, and this time click **beside** the two points into empty space. Type `Frame` again. Section 5.3 describes both ways.
5. Select the four lines of the compartment.
6. Choose **Rectangular pattern** and point to the right with the mouse (see section 4.27).
7. Press `=`. In **Count** type `Compartments`. Press Tab. In **Spacing** type `CompartmentWidth + Divider`.
8. Press Enter.

Figure 71<!--abb:if-regal-felder--> shows the two fields: the count (mark 1) and the spacing (mark 2). Both hold a name, not a number. The spacing is `CompartmentWidth + Divider` because it runs from the left edge of one compartment to the left edge of the next: one compartment plus one divider. The field **Spacing** is narrow and shows only the start of the text.

![Rectangular pattern with formulas: count (1) and spacing (2)](bilder/if-regal-felder.png)

**Part 3: The body.**

1. Finish the sketch and start **Extrude** (see section 9.1).
2. Click the **frame**: the area between the outer rectangle and the compartments. You do not choose a compartment itself.
3. In **Distance** type `30 mm`. Leave **Result** on **New body**.
4. Confirm with **OK**.

**Part 4: Changing the width.**

1. Open **Change parameters**.
2. Change the **Expression** of `Width` to `200 mm`. Press Enter. The shelf has two compartments.
3. Change the width to `300 mm`. The shelf has three compartments.

Figure 72<!--abb:if-regal-breiten--> shows the shelf at the three widths, in the same view.

![The same shelf at 100, 200 and 300 mm width](bilder/if-regal-breiten.png)

This is what happens at the three widths:

| Width | Question 1: at least 300 mm? | Question 2: at least 200 mm? | Compartments | Compartment width | Spacing of the compartments |
|---|---|---|---|---|---|
| 100 mm | no | no | 1 | 80 mm | 85 mm |
| 200 mm | no | yes | 2 | 87.5 mm | 92.5 mm |
| 300 mm | yes | not asked | 3 | 90 mm | 95 mm |

All of this is **one** step for undo. The shelf is not built again. The same steps calculate themselves anew with the new value.

### Several levels: how to read and write them

The shelf has one `if` inside another. That is no magic. The part “value for no” may itself be another `if`. A second question then stands there.

**This is how you read `if(Width >= 300 mm; 3; if(Width >= 200 mm; 2; 1))`:** HalfCube works from left to right and stops as soon as a question is answered with yes.

| Step | HalfCube asks | For yes | For no |
|---|---|---|---|
| 1 | Is the width at least 300 mm? | Result 3. Done. | go on with step 2 |
| 2 | Is the width at least 200 mm? | Result 2. Done. | Result 1. Done. |

So the second question is asked only when the first was answered with no. That is why you already know at question 2 that the width is below 300 mm.

**How to write a stair formula.** First write down what you want: “From 300 mm three compartments. From 200 mm two compartments. Below that one.” Then go like this:

1. Start with the **largest** limit: `if(Width >= 300 mm; 3; 1)`. This gives 3 from 300 mm and otherwise 1.
2. Replace the last result `1` by a new question with the next limit: `if(Width >= 300 mm; 3; if(Width >= 200 mm; 2; 1))`.
3. If you have one more step, replace the last result again by the next question.
4. The last step has no question any more. Its value stands at the very end.
5. At the end, close as many brackets as you opened after an `if`. For two `if` that is two. If one is missing, the field says: “This bracket is never closed.”

> [!TIP]
> Test every limit with three values: just below, exactly on it and above. In the shelf these are 199, 200 and 201 mm, then 299, 300 and 301 mm. This way you find mistakes at the limits, where they are most common.

**The order matters.** With `>=` you start with the **largest** limit. If you turn the order round, HalfCube writes no message, but the shelf never gets three compartments:

`if(Width >= 200 mm; 2; if(Width >= 300 mm; 3; 1))`

At 300 mm the first question (“at least 200 mm?”) is already answered with yes. HalfCube takes 2 and stops. The question about 300 mm is never reached:

| Width | right order (300 first) | wrong order (200 first) |
|---|---|---|
| 100 mm | 1 | 1 |
| 200 mm | 2 | 2 |
| 300 mm | 3 | **2** |
| 400 mm | 3 | **2** |

HalfCube does not warn here. A formula is valid even when one step is never reached. So check every stair formula at its limits.

**It also works from below.** With `<` (“less than”) you start with the **smallest** limit. The result is the same:

`if(Width < 200 mm; 1; if(Width < 300 mm; 2; 3))`

The rule behind it: with `>` and `>=` the largest limit comes first. With `<` and `<=` the smallest limit comes first. This way every question removes the largest or smallest case before the next one comes.

### More examples

Each example has a goal, the parameters, the formula to copy and a small table of what comes out. The numbers are example values.

#### A lid with screws by length

**Goal:** A lid has screws in one row. A short lid gets two, from 120 mm three and from 200 mm four. The screws sit at equal distances between two margins.

| Name | Unit | Expression |
|---|---|---|
| `Length` | mm | `100 mm` |
| `Frame` | mm | `10 mm` |
| `Screws` | No. | `if(Length >= 200 mm; 4; if(Length >= 120 mm; 3; 2))` |
| `ScrewSpacing` | mm | `(Length - 2 * Frame) / (Screws - 1)` |

Draw a screw hole as a circle at the distance `Frame` from the left edge. Arrange it with **Rectangular pattern**: **Count** `Screws`, **Spacing** `ScrewSpacing`.

| Length | Screws | Spacing of the screws |
|---|---|---|
| 100 mm | 2 | 80 mm |
| 120 mm | 3 | 50 mm |
| 160 mm | 3 | 70 mm |
| 200 mm | 4 | 60 mm |
| 230 mm | 4 | 70 mm |

Figure 73<!--abb:if-deckel-laengen--> shows the lid at three lengths.

![The lid at 100, 160 and 230 mm length](bilder/if-deckel-laengen.png)

> [!NOTE]
> The formula of `ScrewSpacing` divides by the number of screws minus 1. That only works because `Screws` never falls below 2. With 1 screw the divisor would be 0, and HalfCube says: “Division by 0 is not possible.” When you divide by a number that `if` gives, make sure that no step gives 0.

#### A table with legs by length: a length as the result

**Goal:** Long tables need thicker legs. Up to 1000 mm length they are 30 mm thick, above that up to 1500 mm they are 45 mm, above that 60 mm.

Here the results are **lengths**. So write the unit with every value.

| Name | Unit | Expression |
|---|---|---|
| `Length` | mm | `800 mm` |
| `LegThickness` | mm | `if(Length > 1500 mm; 60 mm; if(Length > 1000 mm; 45 mm; 30 mm))` |

The dimension of the square leg is `LegThickness`. The formula uses `>`, not `>=`. A table of exactly 1000 mm still has thin legs.

| Length of the table | Leg thickness |
|---|---|
| 800 mm | 30 mm |
| 1000 mm | 30 mm |
| 1200 mm | 45 mm |
| 1500 mm | 45 mm |
| 1800 mm | 60 mm |

#### A flange with holes by diameter

**Goal:** A round plate (a flange) has holes around the middle. Below 80 mm diameter there are 4 holes, from 80 mm there are 6, from 150 mm there are 8. The holes always sit 12 mm from the edge.

| Name | Unit | Expression |
|---|---|---|
| `Diameter` | mm | `100 mm` |
| `Holes` | No. | `if(Diameter >= 150 mm; 8; if(Diameter >= 80 mm; 6; 4))` |

Draw the outer circle with the dimension `Diameter`. Draw a hole of 6 mm diameter whose centre lies on the horizontal line through the origin. Its distance from the origin is `Diameter / 2 - 12 mm`. Arrange the hole with **Circular pattern** around the origin. In **Count** type `Holes` (see Figure 74<!--abb:if-flansch-feld-->).

![Circular pattern: the count of the holes is the parameter “Holes”](bilder/if-flansch-feld.png)

| Diameter | Holes | Distance of the hole centre from the origin |
|---|---|---|
| 60 mm | 4 | 18 mm |
| 79 mm | 4 | 27.5 mm |
| 80 mm | 6 | 28 mm |
| 100 mm | 6 | 38 mm |
| 149 mm | 6 | 62.5 mm |
| 150 mm | 8 | 63 mm |
| 200 mm | 8 | 88 mm |

Figure 75<!--abb:if-flansch-durchmesser--> shows the flange at three diameters.

![The flange at 60, 100 and 200 mm diameter](bilder/if-flansch-durchmesser.png)

> [!NOTE]
> A **circular** pattern has at least 2 places, a **rectangular** one at least 1. If the formula gives less, the field refuses it (see “Common mistakes”).

#### A hole with clearance: `if` in the middle of a calculation

`if` does not only stand alone. You can put it into a calculation like any other value.

**Goal:** The hole for a screw should be a little bigger than the screw. Up to a screw thickness of 5 mm the clearance is 1 mm, above that 2 mm.

| Name | Unit | Expression |
|---|---|---|
| `Screw` | mm | `4 mm` |
| `Hole` | mm | `Screw + if(Screw <= 5 mm; 1 mm; 2 mm)` |

| Screw | Hole |
|---|---|
| 4 mm | 5 mm |
| 5 mm | 6 mm |
| 6 mm | 8 mm |
| 8 mm | 10 mm |

#### Two conditions: `and`, `or` and `not`

With `and`, `or` and `not` you ask several questions at once.

| Word | Means | The question is true when … |
|---|---|---|
| `and` | and | both parts are true |
| `or` | or | at least one part is true |
| `not` | not | the part after `not` is not true |

**With `or`: a thick board for large parts.** A board is 19 mm thick. If it is wide **or** tall, you take 25 mm:

`if(Width > 600 mm or Height > 1200 mm; 25 mm; 19 mm)`

| Width | Height | Thickness |
|---|---|---|
| 500 mm | 1000 mm | 19 mm |
| 600 mm | 1200 mm | 19 mm |
| 700 mm | 1000 mm | 25 mm |
| 500 mm | 1300 mm | 25 mm |
| 700 mm | 1300 mm | 25 mm |

**With `and`: a second row only for large shelves.** A shelf gets a second row of compartments when it is wide **and** tall:

`if(Width >= 200 mm and Height >= 400 mm; 2; 1)`

| Width | Height | Rows |
|---|---|---|
| 100 mm | 300 mm | 1 |
| 300 mm | 300 mm | 1 |
| 100 mm | 500 mm | 1 |
| 300 mm | 500 mm | 2 |
| 200 mm | 400 mm | 2 |

Only when both parts are true does 2 come out. The result suits the field **Count 2** of a rectangular pattern. The field takes a formula like the field **Count** (see section 4.29).

**With `not`:** `if(not (Width > 200 mm); 1; 2)` says the same as `if(Width <= 200 mm; 1; 2)`. After `not` it is best to put a bracket around the condition.

**A condition between two limits.** You write “width between 100 and 200 mm” like this: `Width > 100 mm and Width < 200 mm`. HalfCube does not know the way of writing “100 mm < Width < 200 mm”. The field then says: “This is a second comparison. Join the two with “and”, for example A > 1 and A < 3.”

**`and` comes before `or`.** As with multiplication before addition, HalfCube first works out the `and` parts and then the `or` parts. With brackets you decide the order yourself. An example with the values Width 500 mm, Height 1300 mm, Depth 300 mm:

| Formula | How it is read | Result |
|---|---|---|
| `if(Height > 1200 mm or Width > 600 mm and Depth > 400 mm; 25 mm; 19 mm)` | “Height above 1200 mm”, **or** (“Width above 600 mm” and “Depth above 400 mm”) | 25 mm |
| `if((Height > 1200 mm or Width > 600 mm) and Depth > 400 mm; 25 mm; 19 mm)` | (“Height above 1200 mm” or “Width above 600 mm”) **and** “Depth above 400 mm” | 19 mm |

The two formulas are almost the same, and still something different comes out. When in doubt, use brackets. They say what you mean.

#### Without `if`: a count that grows evenly

When a count grows evenly, it is often shorter without `if`. One compartment per 100 mm of width, at least one and at most four:

`min(4; max(1; floor(Width / 100 mm)))`

This is worked out from the inside to the outside:

1. `Width / 100 mm` divides a length by a length. The result is a number.
2. `floor` rounds down to a whole number.
3. `max` makes sure it is at least 1.
4. `min` makes sure it is at most 4.

| Width | Compartments |
|---|---|
| 50 mm | 1 |
| 100 mm | 1 |
| 199 mm | 1 |
| 200 mm | 2 |
| 300 mm | 3 |
| 400 mm | 4 |
| 500 mm | 4 |

When do you use which? If the count grows in equal steps, `floor`, `min` and `max` are enough (see section 5.10). If the steps are uneven or the results are not a simple calculation, use `if`.

### Common mistakes

The message stands red under the field as long as the formula is not right. Enter does nothing then. The table shows what you may have typed, what the field says and what you do. Figure 76<!--abb:if-feld-wenn--> shows the message for the word “wenn” in a count field.

![The message for “wenn” instead of “if” in the field Count](bilder/if-feld-wenn.png)

| You type | The field says | What is wrong and what you do |
|---|---|---|
| `wenn(Width >= 200 mm; 2; 1)` | Write “if” instead of “wenn”. The words of formulas are the same in every language. | The formula language is English. Write `if(Width >= 200 mm; 2; 1)`. |
| `if(Width >= 200 mm und Height >= 100 mm; 2; 1)` | Write “and” instead of “und”. The words of formulas are the same in every language. | Write `and`. Likewise `or` instead of “oder” and `not` instead of “nicht”. |
| `if(Width >= 200 mm then 2 else 1)` | You do not need “then”. Separate the parts with semicolons: if(condition; value if true; value if not). | There is no “then” and no “else”. You separate the parts with `;`. |
| `if(Width >= 200 mm; 2,1)` | “if” needs exactly three parts, separated by semicolons: if(condition; value if true; value if not). Found: 2. | A part is missing. Here “2,1” is a decimal number. Put in a semicolon: `if(Width >= 200 mm; 2; 1)`. |
| `if(Width >= 200 mm; 2; 1` | This bracket is never closed. | A closing bracket is missing at the end. |
| `if Width >= 200 mm; 2; 1` | “Width” does not fit here. | The bracket after `if` is missing. |
| `if(Width => 200 mm; 2; 1)` | “>” does not fit here. | For “greater than or equal” the equals sign comes last: `>=`. |
| `if(100 mm < Width < 300 mm; 2; 1)` | This is a second comparison. Join the two with “and”, for example A > 1 and A < 3. | Two comparisons in one do not work. Write `if(Width > 100 mm and Width < 300 mm; 2; 1)`. |
| `Width >= 200 mm` | The formula is only a comparison and gives no value. Expected: number. For example if(Width >= 200 mm; 2; 1). | A comparison alone is a question without an answer. Put it into an `if` with two values. |
| `if(Width; 2; 1)` | “Width” is not a condition. Compare two values, for example Width >= 200 mm. | In the bracket after `if` a question with a comparison sign comes first, not a single value. |
| `if(Compartments > 2 mm; 1; 0)` | number > length is not possible. | Both sides of a comparison must be of the same kind. You compare a number with a number: `if(Compartments > 2; 1; 0)`. |
| `if(Width >= 200 mm; Compartments; 5 mm)` | Both values of “if” must be of the same kind: number and length do not go together. | The two values must both be numbers or both be lengths. |
| `if(Wdith >= 200 mm; 2; 1)` | “Wdith” is neither a parameter nor a dimension. | A typing mistake in the name. Check the spelling in the table of the parameters. |
| `if(Width >= 200 mm; 2 mm; 1 mm)` in the field **Expression** of a parameter with the unit **No.** | Expected: number. The formula gives: length. | A parameter keeps the kind it got when it was made. A **number** does not take a length. Write the values without a unit, or make a new parameter with the unit **mm**. Conversely, a parameter with the unit **mm** also takes `if(Width >= 200 mm; 2; 1)` and reads the result as 2 mm, with no message. |

These messages concern **count fields**:

| You type | The field says | What is wrong and what you do |
|---|---|---|
| `if(Width >= 200 mm; 2 mm; 1)` | Expected: number. The formula gives: length. | A count has no unit. Leave “mm” out: `if(Width >= 200 mm; 2; 1)`. |
| `Width / 100 mm` | A count must be a whole number, the formula gives 2.5. Use round(…), floor(…) or ceil(…) to say how to round. | At 250 mm width the formula gives 2.5. Round down: `floor(Width / 100 mm)`. |
| `if(Width >= 400 mm; 0; 1)` | The formula gives 0. At least 1 is needed here. | A count of 0 does not exist. Give the step at least 1: `if(Width >= 400 mm; 1; 2)`. |

**When a change is refused.** HalfCube checks not only the field you type into, but everything that depends on it. With the shelf it goes like this: you set the formula of `Compartments` to `if(Width >= 400 mm; 0; 1)`. HalfCube accepts this as long as the width is below 400 mm. The value 0 is then not in use, and a value that is not in use is checked only for typing mistakes, not for its result. If you change the width to 400 mm, `Compartments` would give 0, and `CompartmentWidth` would have to divide by 0. HalfCube refuses that. The message begins like this: “The formula “(Width - 2 * Frame - (Compartments - 1) * Divider) / Compartments” of the parameter “CompartmentWidth” could then no longer be calculated or would give a value that is not allowed. Division by 0 is not possible.” After that it says how many other formulas are affected. Everything stays as it was: the width keeps its old value, and the shelf does not change.

### What “if” cannot do yet

- **Switch whole steps on and off.** With `if` you cannot say: “A back panel exists only from a certain width.” `if` gives numbers and lengths, not steps. You switch a step off by hand (see section 9.11, “Suppress”).
- **A count of 0.** A pattern has at least one place, a circular one at least two. The field refuses a step with 0.
- **Two comparisons in one.** “100 mm < Width < 300 mm” does not work. Use `and`.
- **A warning for steps that are never reached.** HalfCube does not check whether a stair formula is sorted sensibly (see “The order matters”).

**To remember:**

1. `if(condition; value if true; value if not)`. You separate the parts with `;`.
2. The two values are both numbers or both lengths.
3. With `>=` and `>` the largest limit comes first. With `<=` and `<` the smallest.
4. For a count, give the parameter the unit **No.** A count is whole and at least 1.
5. Test every limit: just below, exactly on it, just above.


# 8 Sketches on body faces

A sketch does not have to lie on one of the three origin planes. You can also put it on a **flat face of a body**, for example on the top of a plate. There you draw the base of a boss or a hole and then pull it up into height (see chapter 9).

Two words first:

- **Body face:** one side of a body, for example the top of a plate. The program calls it “Face · Body1”.
- **Flat:** level, not curved. Only flat faces can carry a sketch.

How to draw, dimension and fix a sketch is described in chapters 4 and 5. This chapter covers only what is different when the sketch lies on a body. How to bring edges and outlines of bodies into a sketch is in section 8.7.

## 8.1 Putting a sketch on a flat body face

**Your goal:** You want to draw on the top of a body.

There are two ways. Both lead to the same result.

**Way 1: first “Sketch”, then the face**

1. In the tab **Body**, in the group **Create**, click **Sketch**.
2. A hint appears above the view: “Choose a plane or a flat face for the sketch”. The three origin planes are drawn stronger.
3. Point at the face with the mouse. HalfCube highlights it.
4. Click the face.

**Way 2: first the face, then “Sketch”**

1. Click the flat face in the view. It is now selected. The status bar says, for example, “Selection: Face · Body1”.
2. Click **Sketch**. The sketch starts on this face at once. You do not have to click anything else.

You can cancel the choice at any time: press **Esc** or right-click into the view. A plain click on a face never starts a sketch unless you clicked **Sketch** before.

After that the sketch opens like any other. The view turns to the face, the sketch palette appears and the tools of the tab **Sketch** are ready. At the top left of the view a badge shows where you are working: the name of the sketch and “on face of Body1”. Figure 77<!--abb:flaeche-skizze--> shows a sketch on the top of a plate. The edges of the face are already there (mark 1). The badge names the face (mark 2).

![A sketch on the top face: the edges of the face are already there](bilder/flaeche-skizze.png)

> [!NOTE]
> A curved face cannot carry a sketch. If you click one, the status line says: “This face is not flat. Sketches only work on flat faces.” The choice stays open, so you can click another face.

### Where the zero point and the axes lie

A sketch has a **zero point** and two **axes**: a horizontal one and a vertical one. On a body face HalfCube sets both like this:

- **Zero point:** the zero point of the whole model, moved straight onto the plane of the face. It can therefore lie **beside** the face.
- **On a horizontal face:** The horizontal axis of the sketch points to the right (+X). The vertical axis points to the back (+Y) on the **top** and to the front (−Y) on the **underside**. A face counts as horizontal if it deviates from the horizontal by 1° at most.
- **On every other face:** The vertical axis points up along the face.

HalfCube stores this direction “up” when the sketch is created. If the body changes later, the sketch stays on its face and follows it, even when the face moves.

## 8.2 A new sketch on the plane of a selected area

**Your goal:** You want to create a second sketch exactly where one already lies, without choosing the plane again.

An **area** is a closed region inside a sketch, for example the inside of a circle. The program calls it “Area 1 · Sketch2”: the number of the area and the name of its sketch. How to select areas is described in section 12.4.

1. Select an area of a shown sketch. You can also select several areas if their sketches lie on the same plane.
2. Click **Sketch**.

The new sketch starts at once on the plane of the selected sketch. It gets the same axes. **Identical sketch coordinates are therefore the same point in space.** This helps, for example, when you want to draw a second shape exactly above a first one. It works for sketches on origin planes just as for sketches on body faces.

The plane is chosen as usual (see section 8.1) if:

- you selected nothing, or something other than areas,
- the selected areas belong to sketches on different planes.

If the face the selected sketch lies on no longer exists in the model, the status line says so, for example “The shown model has no such face. Choose another one.” After that you choose the plane as usual.

## 8.3 The edges of the face in the sketch (projected geometry)

As soon as a sketch lies on a body face, the **border edges of the face** appear in the sketch by themselves. You do not have to draw them. This is called **projected geometry**: the edges of the face are carried over into the plane of the sketch. If they are in your way while you draw, switch off the checkbox **Projected geometry** in the sketch palette (see section 5.6). The edges are then only hidden. They stay part of the sketch and are back as soon as you switch the checkbox on.

What you see there:

- **Lines, circles and arcs:** the edges of the face.
- **Points:** the corners of the edges and the centres of circles and arcs.

How to recognise them and how they behave:

- They have their **own line style and colour**. That tells them apart from your own lines.
- They are **fixed**. You cannot drag or delete them.
- HalfCube works them out **again from the face** at every recalculation. If the plate changes, the edges move with it.
- They bound areas like your own curves. A line you draw from edge to edge therefore splits the face into two areas that you can extrude one by one.
- HalfCube does not put ellipses and splines on the border of the face into the sketch by itself. You bring them in with **Project** (see section 8.7).

A face brings up to 10,000 projected points, lines, circles and arcs. They do not count towards the 10,000 elements of your own that a sketch holds. If a face has more, only that one sketch fails with a message. The rest of the model is still built. The message advises you to use **Choose sketch plane again** (see section 8.5) to take another plane.

## 8.4 Snapping and constraints to the edges of the face

The projected edges are not just decoration. You can use them to **anchor** your sketch.

**Snapping**

While you draw, new points snap to projected corners, centres, lines, circles and arcs. The automatic snap points on curves apply as well (see section 4.10): 25, 50 and 75 % of the length of a projected line or arc, and the four quarter points of a projected circle.

What results depends on what the point snaps to:

- On a **corner** or a **centre**, your point is joined to it (constraint “Coincident”).
- On a **line** or a **circle**, your point then lies on that curve (constraint “Point on curve”).
- On an **arc**, an **ellipse**, an **elliptical arc** or a **spline**, your point then lies on that curve as well (constraint “Point on curve”), just as on your own curves.
- Only on a rational spline and on an ellipse that is nearly a circle does your point only take the position. The calculation does not know these curves as fixed curves, so no later constraint works on them either.

**Constraints and dimensions**

Constraints (see section 5.5) and dimensions (see section 5.2) tie your own geometry to projected corners, centres, lines, circles and arcs. Examples:

- The centre of a circle lies 20 mm from an edge of the face: a dimension between the centre and the edge.
- A line runs parallel to an edge: constraint “Parallel”.
- A point lies exactly on a corner of the face: constraint “Coincident”.
- A line touches a rounded edge of the face: constraint “Tangent” between the line and the projected arc.

**Which constraints work on projected curves:** On projected lines, circles and arcs the same constraints work as on your own curves of that kind, for example **Tangent**, **Point on curve**, **Concentric**, **Equal** and **Midpoint**. The radius, diameter and arc length of a projected arc are reference dimensions only. On projected ellipses, elliptical arcs and splines (from **Project**, see section 8.7), **Point on curve** and **Tangent** work: on an ellipse for a line, on a spline or elliptical arc where your curve joins it at its end. Only **Curvature** works on no projected curve. A rational spline and an ellipse that is nearly a circle only take snap points. Their end points and centres are targets all the same.

Because the projected edges are fixed, three rules apply:

- **Fixed geometry only:** A constraint that joins only projected edges, the origin or the axes is **not added**. A notice says: “The edges of the face, the origin and the axes are fixed. The constraint needs an element of the sketch itself.” The same goes for **Fix** on a projected edge.
- **A dimension on fixed geometry only:** It is added right away as a **reference dimension** (see section 5.4). The notice reads: “The edges of the face, the origin and the axes are fixed: added as a reference dimension.”
- **The tie follows the face.** If the edge moves, your geometry moves with it. If the edge no longer exists, the constraint is left out and a warning names it (see section 8.6). HalfCube never guesses which other edge might be meant.

If a tie to an edge contradicts the rest of your sketch, that is an ordinary contradiction. The message names the dimensions and constraints involved, as in section 5.8.

## 8.5 Choosing the sketch plane again

**Your goal:** An existing sketch is to move to another plane or face. Or you have to repair a sketch whose face was lost (see section 8.6).

This works for **every** sketch, not only as a repair:

1. First finish an open sketch, and confirm or cancel a running command such as extruding.
2. Right-click the sketch, in the browser or in the timeline. With the keyboard, go to the sketch with the arrow keys and press the menu key or **Shift + F10**.
3. Choose **Choose sketch plane again**. Figure 78<!--abb:flaeche-neu-waehlen--> shows the menu.
4. A hint above the view now says “Choose a new face for Sketch2”. Click an origin plane or a flat body face. You can also click the plane in the browser.

![Choosing the plane of an existing sketch again](bilder/flaeche-neu-waehlen.png)

What happens:

- The **drawn geometry stays in sketch coordinates.** It moves along to the new plane. A point at (30, 20) stays a point at (30, 20).
- Constraints on edges the new face does not have are **left out**.
- The change is **one step** for undo (**Ctrl + Z**).
- If you click a face that does not fit, the status line names the reason and the choice stays open:
  - “This face is not flat. Sketches only work on flat faces.”
  - “The shown model has no such face. Choose another one.”
  - “This face is only made by this or a later step. Choose a face that exists before the sketch.”
  - “An earlier step cut this face into several pieces. Choose one of the pieces or another face.”

Below the entry **Choose sketch plane again** the menu has the entries for editing the step (see section 9.11).

The entry **Choose sketch plane again** is always there. While a sketch is open or a command is running, it cannot be used. If you point at it, the hint text gives the reason: “Finish the open sketch first …” or “Confirm or cancel the running step first …”.

Press **Esc** or right-click into the view to cancel the choice. The sketch then stays as it was.

## 8.6 When the face is missing or turns

A sketch on a body face depends on that face. When the body changes, the face can change too. There are three cases.

**The face is gone or split**

An earlier step removed the face or cut it into several pieces. Then:

- The sketch is **marked as failed** in the timeline and in the browser (see section 9.12). It has no face left to be drawn on, so it is missing in the view.
- Later steps built on this sketch **fail** as well. Their message names the step that has to be repaired as the cause, for example “Cause: Sketch2”.
- HalfCube **never guesses** a replacement face. The body stays at the state of the last step that still worked.
- The message at the step says which of the two cases it is. If the face is **gone**, it reads “The face, edge or corner this step refers to no longer exists at this point of the timeline because an earlier step removed it. …”. If it is **split**, it reads “An earlier step cut the chosen face, edge or corner into several pieces, so it is not clear which one is meant. …”.
- Sometimes exactly one piece of a split face is left. The sketch then carries on working on that piece. If several pieces are left, you decide which one is meant.

Figure 79<!--abb:flaeche-fehlt--> shows such a sketch in the timeline. The status bar counts it (“1 problem in the timeline”). If you point at the step in the timeline or in the browser, the reason appears in the hint text.

![A sketch whose face was lost is marked](bilder/flaeche-fehlt.png)

**How to repair it:**

1. Double-click the sketch in the browser or in the timeline.
2. The same choice opens as for **Choose sketch plane again**: “Choose a new face for Sketch2”.
3. Click an origin plane or another flat face. The sketch is repaired and all steps after it are recalculated.

If the sketch fails for another reason, for example because an earlier step failed, no choice opens. The status line then names the reason.

**The face turns**

When it is created, the sketch remembers which direction on the face is “up”. If a later change turns the face so far that this direction points straight out of it, the sketch no longer knows where up is. Then:

- The sketch gets **new axes**, by the same rule as when it was created (see section 8.1).
- The sketch shows a **warning**: “The face of the sketch has turned so far that its axes were aligned again. Choose the sketch plane again to keep this alignment.”
- With **Choose sketch plane again** (see section 8.5) you store a new direction. The alignment is fixed again after that.

**An edge of the face is gone**

If a constraint or dimension is tied to an edge the face no longer has, it is **left out**. A warning names it: “Constraints or dimensions refer to edges of the face that no longer exist. They are left out …” Check the sketch then and create the tie again on another edge.

You see warnings in the browser as a warning triangle next to the sketch. It has the warning colour and is not red like an error. If you point at it, the reason appears in the hint text. The status bar counts warnings among the “problems in the timeline”.

## 8.7 Projecting bodies into the sketch

**Your goal:** You want to bring edges, faces or the outline of a body into your sketch so you can draw along them. Or you want to know where a body cuts the sketch plane.

In section 8.3 the border edges of the face the sketch lies on appear by themselves. With the tools **Project** and **Intersect** you bring **any** part of a body into the sketch, also on an origin plane.

The tools are in the tab **Sketch**, in the group menu of **Create**. You open the group menu with the small arrow under the group name (see section 3.3). They work only with the 3D view. Figure 80<!--abb:skizze-projizieren--> shows the tool **Project** with the tick box **Whole body**.

![A sketch with projected edges of a body and the tick box “Whole body”](bilder/skizze-projizieren.png)

### Project

How to project:

1. Open the sketch you want to project into.
2. Click **Project** in the group menu of **Create**.
3. Point at an edge or a face of a body in the view. HalfCube highlights what a click would take. The hint above the view says: “Project: click an edge or a face of a body. It stays linked to the body.”
4. Click it. The geometry appears in the sketch at once. Every click is **one** undo step.
5. Click more edges or faces, or press **Esc**. The tool stays on until you press **Esc**.

With the tick box **Whole body** you click a **whole body** instead of an edge or a face.

What you get:

| You click | What comes into the sketch |
|---|---|
| an **edge** | The edge, projected exactly. Lines stay lines, circles become circles. An edge seen from the side becomes a line. An edge that runs along the sketch normal becomes a point. Ellipses and splines are kept. |
| a **face** | All its edges, projected the same way. |
| a **whole body** | Its outline, that is the border of its shadow on the sketch plane. |

### Taking over from another part

When you edit a part at its place (see section 9.52), the other parts are pale. With **Project** you can take something over from them too:

1. Choose **Project** and point at an edge or face of a pale part. The hint says: "Other part: a click takes over its outline as a fixed copy."
2. Click it. The edge or the outline of the face comes into the sketch where the part stands now.

This is a **copy**: the curves are fixed and belong to you. They are not linked to the other part. If you change or move it later, the copy stays as it is; there is no button to update it. You cannot take over a **whole body** of another part, only edges and faces.

### Intersect

**Intersect** shows **where** a body cuts the sketch plane. You work as with Project.

- If you click a **face** or a **whole body**, the curves where it cuts the sketch plane appear.
- If you click an **edge**, the points where it crosses the sketch plane appear.

The hint reads: “Intersect: click a face or an edge of a body that cuts the sketch plane.”

### How projected geometry behaves

- It is **fixed**. You cannot drag it. With **Remove projection** (see below) you take it out of the sketch. It has the same line style of its own as the edges of the face in section 8.3.
- It stays **linked** to the body. HalfCube works it out again at every rebuild. When the body changes, the geometry moves with it.
- You can snap to it, set constraints and add dimensions as in section 8.4. Ellipses, elliptical arcs and splines also take snap points and bound areas. Section 8.4 says which constraints work on them.
- You can only project bodies that are made **before the sketch** in the timeline. Otherwise the message says: “This body is only made after the sketch in the timeline. Only what is there before the sketch can be projected.”
- If a click brings nothing new, the message says: “This brings nothing new into the sketch: it does not meet the sketch plane or is in the sketch already.”

### Breaking the link

You can turn projected geometry into your own. It then no longer follows the body.

1. Select the projected geometry with the tool **Select**.
2. A small card with the button **Break link** appears under the hint line (see Figure 81<!--abb:skizze-verknuepfung-loesen-->).
3. Click it.

After that the geometry is yours. It stays where it is and is **fixed**. Constraints that referred to it now refer to the copy. If you selected geometry from several sources, everything is **one** undo step.

The edges of the face the sketch lies on cannot be unlinked. They belong to the sketch plane. The message then says: “Only projected geometry can be unlinked. The edges of the face the sketch lies on belong to the sketch plane.”

![The card “Break link” with projected geometry selected](bilder/skizze-verknuepfung-loesen.png)

### Removing the projection

You can also take a projection out of the sketch completely. Then nothing of it is left, not even a copy.

1. Select the projected geometry with the tool **Select**.
2. Click **Remove projection** on the card under the hint line. It stands next to **Break link**. Or press **Delete**.

The source leaves the sketch. Everything it brought in disappears, and with it the constraints and dimensions that referred to it. Your own geometry stays where it is, only without those constraints. If you selected own elements and projected geometry together, **Delete** takes both in **one** undo step. The same goes for geometry from several sources.

HalfCube refuses to remove, and changes nothing, when:

- only edges of the face the sketch lies on are selected. The message says: “Only geometry a projection brought into the sketch can be removed this way. The edges of the face the sketch lies on belong to the sketch plane.” If such edges are selected together with own elements, the edges are simply left standing.
- a dimension that would disappear with the projection is used in the formula of a value or parameter. The message names the formula.

# 9 Bodies: functions, timeline, transparency

A sketch becomes a part only when you pull it up into height. This is called **extruding**. A rectangle becomes a block, a circle becomes a cylinder. The result is a **body**: a solid part with faces, edges and volume.

This chapter shows you:

- how to extrude, and all the fields of the dialog (sections 9.1 to 9.7),
- how to change an extrusion later and choose a lost face again (sections 9.8 and 9.9),
- how the timeline remembers every step (section 9.10) and how to rename, delete, suppress and roll back steps (section 9.11),
- what to do when a step fails (section 9.12),
- how to make a body transparent (section 9.13),
- which further functions there are and how their dialogs are built (sections 9.14 and 9.15),
- the individual functions: extruding with more options, revolve, hole, sweep, loft, basic bodies, coil, pipe, pattern, mirror, rib and web, emboss, thread and thicken (sections 9.16 to 9.29),
- how to create auxiliary planes, axes and points (section 9.30),
- what to do when a function computes nothing (section 9.31),
- how to change a body: Press/Pull, Fillet, Chamfer, Shell, Draft, Scale, Combine, Offset and Replace face, splitting, Move and Copy, Align, Remove, Delete and Recompute all (sections 9.32 to 9.49),
- what to do when a step makes the computation crash (section 9.50),
- how to build a device from components, connect parts and look at it pulled apart (sections 9.52 to 9.55),
- how to show in Animation the way it moves, and make a video of it (sections 9.56 to 9.60),
- how to render a picture like a photo (sections 9.62 to 9.66).

## 9.1 Starting to extrude

<!--clip:extrude-->

**Your goal:** You want to pull a finished sketch or a body face up into height.

You can extrude two kinds of shapes:

- an **area of a sketch**: a closed region in a sketch, for example the inside of a rectangle. The program calls it “Area 1 · Sketch1” (see section 8.2).
- a **flat face of a body**. The program calls it “Face · Body1”. This is how you make a body thicker or put something on top of it.

All settings are in a small window at the top left of the view, the **Extrude** dialog. Figure 82<!--abb:koerper-dialog--> shows it with all its fields. The marks show the order from top to bottom: 1 profile, 2 direction, 3 distance, 4 result, 5 OK. At mark 4 **Join** is chosen, so the row for the target body stands below it (see section 9.15). Here an area of a sketch is extruded, so the first field is called **Profile**. For a body face it is called **Face** (see section 9.2).

![The “Extrude” dialog and its fields](bilder/koerper-dialog.png)

### How to start

1. In the tab **Body**, in the group **Create**, click **Extrude**. Or press the key **E**.
2. If you selected something beforehand, the dialog opens at once (see the table). Otherwise a hint appears above the view: “Choose a sketch area or a flat body face to extrude”.
3. Point at an area or a face with the mouse. HalfCube highlights what a click would take.
4. Click it. The dialog opens, and the preview appears in the view at once.

Press **Esc** or click **Extrude** a second time to cancel the choice.

If **Extrude** was your last command, the **Space bar** starts it again too (see section 3.3).

| What you selected beforehand | What happens |
|---|---|
| an area of a sketch | The dialog opens with this area. |
| exactly one flat face of a body | The dialog opens with this face. |
| a sketch (in the browser or in the timeline), or lines of exactly one sketch that has exactly one closed area | The dialog opens with that area. |
| a sketch with several areas, lines of several sketches, several things or nothing | HalfCube asks: you click the area yourself. |
| a curved face | Nothing starts. The status line says: “This face is not flat. Only flat faces can be extruded.” |

### From an open sketch

You do not have to finish the sketch first. Press the key **E** in the open sketch:

1. HalfCube finishes the sketch.
2. If the sketch has exactly one closed area, the dialog opens with it. If it has several, you choose one.
3. The view turns to a spatial view. Looking straight onto the sketch plane, you could not see the height. HalfCube goes back to the view from before the sketch. If that view looked straight onto or along the plane, HalfCube takes an isometric view (obliquely from the front, right and above). The view is zoomed so that everything is visible.

If the sketch has no closed area yet, it stays open. The status line says: “The sketch has no closed area yet that can be extruded. It stays open.” The sketch does not have to be fully constrained. A closed area is enough.

### When the button does not work

If **Extrude** is grey, the hint text gives the reason:

- “Extruding needs a finished sketch with at least one closed area, or a body with a flat face.”
- “The engine is not ready right now.” The **engine** is the program in the background that calculates the bodies. Wait a moment (see section 21.2).

In the group **Create** there are also **Revolve**, **Hole** and, in the group menu, further functions (see section 9.14). In the group **Modify** are the tools that change an existing body, for example **Fillet** (see section 9.32). Its group menu also holds **Change parameters** (see chapter 7).

> [!NOTE]
> While the dialog is open, only the dialog is yours. **Sketch** is off (“Confirm or cancel the open function first.”). **Undo** is off (“Confirm the extrusion with OK or cancel it first.”). Selecting in the view does not work. The status bar says “Extrude1 is being edited”.

## 9.2 Choosing the face

The first row of the dialog shows what you extrude. For an area the row is called **Profile**. A **profile** is the area of a sketch that is pulled up into height. Next to it stands “Area 1 · Sketch1”: the number of the area and the name of its sketch. For a body face the row is called **Face**, with, for example, “Face · Body1” next to it.

**Choosing another one:** With the dialog open, simply click another area or another flat face in the view. Your entries so far are kept.

Good to know:

- **Area on a body face:** If a sketch lies on a body face (see chapter 8), a click **inside the area** takes the area. A click **outside every area** takes the body face. The highlight under the pointer shows what your click takes. This way you extrude a circle on a plate and not the whole plate by accident.
- **Hidden sketches:** Their areas are still offered in the **Extrude** command, but not when selecting normally (see section 12.4).
- **Curved faces** are refused: “This face is not flat. Only flat faces can be extruded.”
- **Preview of a join:** While you preview **Join**, the body you join to cannot be clicked. A click on it says: “While a join is previewed, the body cannot be clicked. Set “Result” to “New body” for a moment to choose another face.”
- **If you change the sketch** while you extrude, an area can disappear. Then it says under the dialog: “The chosen area no longer exists because the sketch changed. Choose it again in the view.”

## 9.3 Direction: one side, symmetric, reverse

The row **Direction** decides where the body grows.

| Choice | Effect |
|---|---|
| **One side** (default) | The body grows on one side of the sketch by the **distance**. |
| **Symmetric** | The value is the **total thickness**. Half lies on each side of the sketch. |

Two more choices, **Two sides** and **Up to object**, are described in section 9.16.

Which side “one side” is depends on the plane: for a sketch on **Top (XY)** the body grows upwards, on **Front (XZ)** towards the front and on **Right (YZ)** towards the right. For a body face it grows out of the body.

The button next to the choice is called **Reverse direction**. It turns the direction around: the body then grows to the other side, for a body face into the body.

With **Symmetric** there is no opposite direction. The button is then off. Its hint text says: “With “Symmetric” and “Two sides” the extrusion goes to both sides, so there is no opposite direction.” If you switch back to **One side**, the direction is as you had it before.

Below the field **Distance**, a line explains your choice: “The area is pulled to one side of the sketch by this distance.” or “Total thickness, half on each side of the sketch.”

## 9.4 The distance

The field **Distance** decides how tall the body gets. With **Symmetric** it is called **Total thickness**.

- **The start value is 10 mm.** It is written in the unit of your document (see section 20.4). It is **selected** when the dialog opens: you simply type the number and it replaces the start value at once.
- **The preview follows every entry.** The new body appears in the view, slightly transparent.
- **You can write a unit behind the number**, for example `4 cm`. Without a unit, the unit of the document applies. You write decimals with a point or with a comma.
- **You can type a formula**, for example `d0 / 4` (see section 5.10). The field then shows the result behind the formula, for example “= 15 mm”. If the dimension d0 changes, the distance follows by itself. When you open the step later, the formula stands in the field. That also holds if you have reversed the direction.
- **You can also drag the arrow.** In the view an arrow stands at the face. If you drag it, the value in the field changes with it.

Not every value is allowed:

| You type | What happens |
|---|---|
| `0` | The field turns red: “The distance is 0. Enter a length above 0 or drag the arrow in the view.” **OK** is off. A length of 0 creates **no step**. |
| a negative number | “The distance must be greater than 0. For the other direction use the “Reverse direction” button.” |
| text that is not a number, or an unknown unit | A message under the field names the problem, for example ““abc” is not a number. Examples: 40, 12.5 mm, 4 cm, 30°.” |
| a value that is too large | A message names the limit. Lengths go up to 500 m. |

The field turns red only after you have used it. With an invalid entry, the preview stays at the last valid value.

## 9.5 Result: new body, join, cut, intersect

The row **Result** decides what the pulled part becomes. Sections 9.15 and 9.16 explain it for all functions:

| Choice | Effect |
|---|---|
| **New body** | The part becomes a body of its own. It gets its own entry in the browser, for example “Body2”. |
| **Join** | The part is **merged** into an existing body; no new body is made. You choose the body to join to (the **target body**). |
| **Cut** | The part is taken away from one or more chosen bodies. The extrusion mills a pocket or a hole. |
| **Intersect** | Of the chosen bodies only what lies in the pulled part is left. |

**What is chosen first:**

- A sketch on an origin plane starts with **New body**.
- A **body face** and an **area of a sketch on a body face** start with **Join**, into the body of that face. **New body** stays selectable.

**The target body:** With **Join**, the row **Body to join to** appears below, with the names of the possible bodies. With **Cut** and **Intersect** it is called **Bodies it acts on** (see section 9.15). You can only choose bodies that an earlier step made. If there is none, it says: “There is no body yet that this could be applied to.” As long as no body is chosen, **OK** is off and the dialog says: “Choose the body the extrusion works on.”

HalfCube cannot calculate two cases. Then a box with the headline “No preview possible” appears under the dialog. You see the reason under **Show details**:

- **The part does not touch the body.** The reason reads: “The new part, or a piece of it, does not touch the body it should be joined to. A separate part would result in the body.” Choose **New body** or change the distance.
- **The part lies entirely inside the body.** The reason reads: “The new part lies entirely inside the body it should be joined to. Joining adds nothing.” This happens, for example, when you pull a body face into its own body with **Reverse direction**. Reverse the direction again.

Each of these messages carries a code, for example `HC-EXTRUDE-JOIN_DISJOINT`. The headline and the code are always there. You see the reason and further details with **Show details**. With **Copy** you take the whole text with you (see sections 9.6 and 21.1).

## 9.6 Confirming or cancelling

There are two buttons at the bottom of the dialog:

- **OK** applies the extrusion. The key **Enter** does the same as long as the cursor is in the dialog. It is in the field **Distance** from the start.
- **Cancel** discards everything. The key **Esc** and the red button at the top right of the dialog (“Close the “Extrude” window”) do the same. Nothing in the document changes.

With **OK**:

- The extrusion becomes **one step** in the timeline and **one step** for undo.
- With **New body**, the body appears in the browser.
- The sketch that was used is hidden (see section 9.7).

**OK** is off as long as something is missing:

- no face chosen,
- the distance is not a valid length,
- with **Join**, no target body is chosen,
- the values do not make a valid step.

What is missing in the distance, the target body or the values is said by the line under the distance. If the face is missing, the first row says “No area chosen”.

**When the calculation fails**

A box then appears under the dialog. It shows a short **headline** and a **code**, for example “No preview possible (HC-EXTRUDE-JOIN_DISJOINT)”. Both always stay visible. The **reason** is the first paragraph behind the arrow **Show details**. An explanation and technical details follow. **Copy** takes the whole text with you, even while the details are folded. The headlines:

- **No preview possible:** Behind the arrow first comes the reason, then: “These values give no body. Change the distance or choose another area.”
- **Extrusion not applied:** Behind the arrow first comes the reason, then: “The extrusion was not applied, the document stays unchanged.”
- **The engine did not compute the preview:** This headline has no reason of its own. Behind the arrow it says: “The engine crashed or did not answer. It is being restarted and the preview comes back by itself. Your input is kept.” You do not have to do anything (see section 21.2).

## 9.7 The sketch that was used is hidden

If you confirmed a **new** extrusion from areas of a sketch, HalfCube hides that sketch. This happens in the **same step** for undo. The reason: the lines of the sketch would otherwise lie on the new body and cover its faces.

- **Undo** (**Ctrl + Z**) undoes the extrusion **and** shows the sketch again.
- The **eye** at the sketch in the browser brings it back at any time (see section 4.3).
- An extrusion of a **body face** hides nothing. Also when you change an **existing** extrusion (section 9.8), everything stays as it is.

## 9.8 Changing an extrusion later

**Your goal:** The plate is to become thicker. Or the body is to grow to the other side.

1. Double-click the step of the extrusion in the **timeline**. Or double-click the **body** in the browser. That opens the step that made it.
2. The dialog opens with the values of the step. The status bar says “Extrude1 is being edited”.
3. Change what you want: distance, direction or result.
4. Click **OK**.

All later steps are recalculated. **OK** is one step for undo. No eye changes.

What can be changed:

- **For an area of a sketch:** The sketch stays the same. But you can click another area of the **same** sketch. You change the sketch itself by opening it (see section 4.2).
- **For a body face:** You can click another flat face. It must belong to a body that an **earlier** step made. Otherwise the status line says: “This face belongs to a body that this step or a later step makes. Choose a face of a body from an earlier step.”
- **Result:** You can switch from **New body** to **Join** if no later step needs the body. If one does, the dialog says: “The body “Body1” is used by Extrude2. This step can no longer make it.”

Opening works only when no sketch is open and no other command is running. A suppressed step and a step behind the rollback marker cannot be opened either (see section 9.11).

If an earlier step made the area of the extrusion disappear, the step fails (see section 9.12). Open it and click the area again (see section 9.9). The dialog says: “The chosen area no longer exists because the sketch changed. Choose it again in the view.”

## 9.9 Choosing a lost face again

**Your goal:** An extrusion is red because its face or its area is missing. You want to repair it.

An extrusion starts from a **body face** or from an **area of a sketch**. If an earlier step changes the body or the sketch so that this face or area is missing, the extrusion fails. HalfCube **never guesses** a replacement face and does not pick one by itself. You choose again. There are two cases:

- **Lost:** The face no longer exists at this point of the timeline, and nothing of it is left.
- **Ambiguous:** An earlier step cut the face into several **pieces**. It is then not clear which one is meant. If exactly one piece is left, HalfCube takes that piece, and there is no error.

**How you see it:** The step is marked red in the timeline and in the browser (see section 9.12). If the step starts from a body face, the row of that body in the browser is red too. The body stays at the state of the last step that still worked.

**How to choose again:**

1. Double-click the red step in the timeline. You can also double-click the red body row in the browser. It opens the step that failed on that body. The other way, through the menu, is described in the next paragraphs.
2. The dialog **Extrude** opens. The field **Face** is red, for an area of a sketch the field **Profile**. It shows a broken link. For a lost face it says **Reference lost**, for a split face for example **Ambiguous: 2 pieces** (see Figure 83<!--abb:koerper-bezug-zustaende-->). Next to it is the button **Choose again**. If you point at the field, the hint text names the reason, for example “The face “End face of Extrude1” no longer exists at this point of the timeline. HalfCube does not look for a replacement by itself.”
3. Under the dialog there is a box with the headline “No preview possible” and the code `HC-EXTRUDE-REFERENCE_LOST` or `HC-EXTRUDE-REFERENCE_AMBIGUOUS`. Under **Show details** the reason follows, for example “The face “End face of Extrude1” no longer exists”. For a split face it reads “… is cut into 2 pieces”. Further down you find the stored name of the face and, for a split face, the names of the pieces.
4. For a split face, the pieces are highlighted in the view, like a selection. The highlight chooses nothing.
5. In the view, click the face that is meant: for a split face one of the pieces, otherwise another flat face. It must belong to a body that an earlier step made. For an area, you click an area of the sketch. You can click **Choose again** first. The field is then empty and says “Choose in the view”. Under it says “Click the new face in the view.” **OK** stays off until you have chosen something.
6. Click **OK**. The step is repaired, and all steps after it are recalculated. **OK** is one step for undo.

![The field “Face” in two states: “Reference lost” (left) and “Ambiguous: 2 pieces” (right)](bilder/koerper-bezug-zustaende.png)

With **Cancel** or Esc nothing changes. The step stays red.

**The entry “Choose again” in the menu.** You can also start the choice directly: right-click the red step in the timeline or the red body row in the browser. With the keyboard, go to the step and press the menu key or **Shift + F10**. At the top of the menu is **Show error** (see section 9.12), below it **Choose again**, set apart from **Rename** by a line (see Figure 84<!--abb:koerper-schritt-menue-neu-waehlen-->). The entry opens the dialog of the step straight in the state of choosing: the broken field is empty and waits for your click in the view, and **OK** is off. On a body row it acts on the step that failed on that body, just like the double-click.

![The menu of a red step with “Show error” and “Choose again” at the top](bilder/koerper-schritt-menue-neu-waehlen.png)

- The entry appears only if the face or the area of the step is lost or ambiguous.
- While a sketch is open, it is grey and says “Finish the open sketch first.” While a dialog is running, it is grey and says “Confirm or cancel the running step first.”
- **Sketches** do not have the entry. They keep **Choose sketch plane again** (see sections 8.5 and 8.6).

The message at the failed step (see section 9.12) names both ways: “… Choose it again: for a sketch with “Choose sketch plane again”, otherwise with “Choose again” in the context menu of the step, or by double-clicking the step and using “Choose again”.”

**All broken references at a glance.** When several steps are red you do not have to look for them one by one. At the bottom of the status bar, in red, it says **… broken references** (1), for example “2 broken references”. The button appears only while at least one step has a lost or ambiguous face, edge, corner, sketch plane, area or body. A click opens the **Broken references** window (see Figure 85<!--abb:koerper-defekte-bezuege-->).

![The “Broken references” window with the table, the field with the whole sentence and the button “2 broken references” in the status bar](bilder/koerper-defekte-bezuege.png)

- **The table (2):** One row per step, in the order of the timeline. It names the step, **what it has lost** (for example sketch plane, profile, face, edge or body) and the **state**: **Reference lost**, **Ambiguous** (an earlier step cut the face into pieces) or **Body ended** (an earlier step took the body out of the result). The first row is chosen when the window opens. You choose another with a click or with the arrow keys.
- **The field below (3):** It shows the **whole sentence** of the chosen row, exactly the sentence the red step in the timeline says. Nothing is shortened, and the field never changes the size of the window. **Copy** puts the sentence on the clipboard. Under the field it says which other steps only build on a broken step: they have nothing to choose and come back by themselves as soon as that step is calculated again. The engine reports only the first finding of each step. After a repair the same step may name another reference. It then appears in the list again.
- **Show (4):** The window closes, the step is chosen in the timeline and flashes once. Nothing changes in the document. Over the view stands **Back to Broken references** with the name of the step. A click on it opens the list again with the same row. The cross beside it hides the button.
- **Choose again (5):** The window closes and the step opens exactly as with **Choose again** in the step’s menu (see above): the broken field is empty and waits for your click in the view; for a sketch you choose the plane again. The dialog of the step stands below the button **Back to Broken references**. **OK** is one undo step. After that **Back to Broken references** leads to the list, and the entry is gone from it. Steps whose reference is chosen only in their own dialog have the button **Open step** instead of **Choose again**.
- **What HalfCube never does:** The list says what is missing. It **suggests nothing** and **preselects nothing**: no face by position and no picture of the old place. You point in the view at what is meant.
- **While a sketch is open,** **Choose again** and **Open step** wait and say why in their tooltip. **Show** always works.

## 9.10 The timeline

The **timeline** is at the bottom edge of the window. It remembers **every step** you make. Everything stays changeable. If a sketch changes, the bodies built on it are recalculated.

Figure 86<!--abb:koerper-zeitleiste--> shows the timeline of a part with four steps. The first sketch is open and shows its steps. The minus that closes it again is framed.

![The timeline with an open sketch](bilder/koerper-zeitleiste.png)

**What is in the timeline:**

- Each **sketch** is **one** step with the pencil symbol, for example “Sketch1”.
- Each **extrusion** is a step with the extrude symbol, for example “Extrude1”.
- A step you are making in the dialog right now is already at the end, for example as “Extrude2 (in progress)”.
- To the left of the position sits the **playback bar** with six small buttons (see section 9.11, “Playing the timeline”).
- On the right is the position, for example “Position: step 4 of 4 · Part”. The first number says how many steps are calculated. As long as you have not rolled anything back, that is the last step. With the rollback marker the number becomes smaller (see section 9.11).
- Between the steps, at the end of the row, stands a thin vertical bar with a small head. That is the **rollback marker** (see section 9.11). It lies in the space between two steps and needs no room of its own: wherever you drag it, or however it travels during playback, **no step moves**.
- A step with a dashed border, pale text and a small sign is suppressed or rolled back and is not calculated (see section 9.11).
- If the document is empty, it says “No steps yet. The first step is made by the sketch.”

**Steps inside a sketch:** At the right edge of each sketch there is a small **plus**. It unfolds the steps **inside** the sketch, in the order in which you made them: lines, rectangles, circles, arcs, polygons, slots, ellipses, splines, conics, points, texts, mirrors, patterns, dimensions and constraints. A rectangle is **one** step, even though it has four lines. So is a polygon, a slot, a mirror or a pattern, with names such as “Arc 1”, “Slot 1” or “Pattern 1”. The names are the same as in the sketch, for example “Rectangle 1”, “d3 · 40 mm” or “Parallel: Rectangle 1, Line 3”. A click on an inner step only highlights it. When the sketch is unfolded, a minus stands where the plus was. A click on it folds the sketch again.

**What you do with a step:**

| Action | Effect |
|---|---|
| Click | selects the step (highlighted) |
| Double-click a **sketch** | opens the sketch for editing |
| Double-click an **extrusion** | opens the dialog (see section 9.8). A red step opens so that you can choose its face again (see section 9.9). |
| Right-click a step | opens the menu of the step. For a **sketch**, **Choose sketch plane again** is at the top (see section 8.5). Below it are the entries for editing (see section 9.11). |
| **F2** | renames the selected step (see section 9.11) |
| **Del** | deletes the selected step after asking (see section 9.11) |
| Drag the marker | rolls the model back to an earlier state (see section 9.11) |
| Drag a step, or **Alt + Left/Right arrow** | puts the step in another place (see section 9.11, “Reordering steps”) |
| **Shift + click**, **Ctrl + click** | chooses several steps, for example to group them |
| **Ctrl + G** | puts the chosen steps that stand next to each other into a group (see section 9.11, “Grouping steps”) |

If a sketch or an extrusion is selected, **E** starts with it (see section 9.1).

**Icons only or with names:** By default the timeline shows only symbols. If you want to see the names next to them: **Settings** > tab **Display** > **Timeline** > **With names**. The choice is **Icons only** or **With names**, the default is **Icons only**, and it applies at once (see section 16.5).

**Groups:** By default all steps stand **alone** in one row. Grouped steps (see section 9.11, “Grouping steps”) only appear as strips when you switch on **Settings** > tab **Display** > **Show groups in the timeline** (see section 16.5). The groups stay in the document even while the display is off.

A part from file stands in the timeline with all its steps as **one sign** (see section 9.61).

## 9.11 Editing steps: rename, delete, suppress, roll back

**Your goal:** You want to rename a step, remove it, or take it out of the model for a while. Or you want to see what the part looked like before a certain step.

This works in the **timeline** and in the **browser**. Every action is **one** step for undo (**Ctrl + Z**). There are four actions:

| Action | Effect |
|---|---|
| **Rename** | The step gets a new name. |
| **Delete** | The step and everything that builds on it disappears from the document. |
| **Suppress** | The step is not calculated for a while, but stays in the document. |
| **Roll back** | From one place in the timeline on, nothing is calculated. The steps stay in the document. |

### The menu of a step

1. Right-click a step in the timeline. In the browser you click a sketch or a body. With the keyboard, go to the step with Tab or the arrow keys and press the menu key or **Shift + F10**.
2. Choose an entry.

| Entry | What it does |
|---|---|
| **Show error** | Only for a red step (see section 9.12). Opens a window with the whole message, which you can copy. It is at the very top and always works, also while a sketch is open. |
| **Choose again** | Only for a red step whose face or area is lost or ambiguous (see section 9.9). It stands below **Show error**, set apart from the others by a line. |
| **Rename** | Opens a field for the new name. |
| **Suppress** or **Stop suppressing** | Switches the step off or on again. Which entry is shown depends on the step. |
| **Roll back before this step** | Puts the rollback marker before the step. |
| **Marker to the end** | Puts the marker at the end of the timeline. All steps are calculated again. |
| **Delete** | Asks, then deletes the step with everything that builds on it. |

The menu of a **sketch** has **Choose sketch plane again** above these entries (see section 8.5). The menu of a **body row** in the browser has **Transparency** (see section 9.13) and below it (for a red body **Show error** first) **Rename**, **Suppress the step that makes it** (or **Stop suppressing its step**) and **Delete**. The marker belongs to the timeline, so its entries are missing on a body.

**The lines in the menu:** A line separates the entries for editing from what stands above them. In the menu of a sketch it comes after **Choose sketch plane again** (see Figure 87<!--abb:koerper-schritt-menue-skizze-->), in the menu of a body row after **Transparency**. There is also a line before **Suppress** and before **Delete**, and a line separates **Choose again** from **Rename**. For a red step **Show error** stands above **Choose again**, with no line between them.

![The menu of a sketch in the browser: a line separates “Choose sketch plane again” from the editing entries](bilder/koerper-schritt-menue-skizze.png)

**When an entry is grey:** It stays in the menu and says why it does nothing. While a sketch is open, **Suppress**, **Roll back** and **Delete** are grey: “Finish the open sketch first.” While a dialog such as **Extrude** is running, they and **Rename** are grey: “Confirm or cancel the running step first.” **Rename** also works while a sketch is open. If the marker is already there, the entry is grey: “The marker is already before this step.” or “The marker is already at the end.”

### Renaming a step

A good name helps you read the timeline, for example “Floor plan” instead of “Sketch1”. Bodies can be renamed too.

1. Click the step and press **F2**. Or choose **Rename** in the menu. For a step in the timeline a small field appears above the step. In the browser the row itself becomes the field.
2. The old name is selected. Type the new name.
3. Press **Enter**. A click next to the field also takes a valid name. With **Esc** you discard the change.

While a dialog such as **Extrude** is running, the field does not open, not even with **F2**. The status bar names the reason: “Confirm or cancel the running step first.” While a sketch is open, renaming still works.

The name has to follow these rules. While you type, a red box next to the field shows what is wrong, and the field gets a red frame (see Figure 88<!--abb:koerper-umbenennen-fehler-->). These are the rules and messages:

| Rule | Message |
|---|---|
| not empty | “Required: please enter a value.” |
| at most 64 characters | “Too long: 70 of at most 64 characters.” |
| no line break | “The name cannot contain a line break.” |
| not taken yet | “This name is taken. Choose another one.” |

![The name field reports while typing that the name is taken](bilder/koerper-umbenennen-fehler.png)

The names of the steps are unique, whether sketch or extrusion. Upper and lower case and spaces at the ends do not count: “sketch2” is the same name as “Sketch2”. The names of bodies are unique among the bodies. After renaming, the status bar says “Renamed: Floor plan”. You rename an extrusion in the timeline, because it has no row of its own in the browser.

### Deleting a step

1. Click the step and press **Del**. Or choose **Delete** in the menu. In the browser this also works on a body row. HalfCube then deletes the step that made the body.
2. A question appears. It names what will happen (see below).
3. Click **Delete**. The button **Cancel** has the focus. So Enter and Esc cancel.

While a sketch is open or a dialog is running, the question does not appear at all. The status bar names the reason instead (see “When an action is not possible or does not work” further down).

The headline of the question names the step and, if some build on it, their number, for example “Delete “Sketch1” and 3 steps that depend on it?” or, for exactly one, “Delete “Sketch1” and 1 step that depends on it?”. For a body it reads “Delete the body “Body2”?”. Below it, as far as they apply (see Figure 89<!--abb:koerper-loeschen-rueckfrage-->):

- “These steps build on it and are deleted with it:” with the list of the steps.
- “These bodies are only made by the deleted steps and disappear:”
- “These bodies stay, but lose what the deleted steps did to them:”
- “Analyses that point at them are removed or adjusted: …”
- ““Undo” (Ctrl + Z) brings everything back in one go.”

![The question when deleting: the steps that build on it are listed](bilder/koerper-loeschen-rueckfrage.png)

After deleting, the status bar says, for example, “Deleted: Sketch1 and 3 steps that depend on it” or “Deleted: Sketch1 and 1 step that depends on it”.

**What counts as dependent:** A step builds on an earlier one if it needs it to exist. An extrusion needs the sketch of its area. A step on a body face needs the step that made the body. A join needs the step that made the target body. A step that only changed a body does not take the body along: if you delete it, the body stays without that change (the question names it under “These bodies stay …”). A step whose **formulas** use values of a deleted step belongs to it as well (see section 5.10). HalfCube never moves a reference to another step.

**When nothing is deleted:** If a formula would stay that needs a value from the deleted steps, HalfCube refuses to delete. The message “”Sketch1” cannot be deleted” (`HC-MAIN-027`) names the value and the formulas. It reads, for example, “The dimension d0 in Sketch1 is still in use, by the dimension d5 in Sketch2. Change or remove those formulas first.” Do exactly that, then the step can be deleted.

### Suppressing a step

**Suppress** takes a step out of the model for a while without deleting it. That is useful to see what the part would look like without it, or to narrow down an error.

1. Right-click the step and choose **Suppress**. For a body you choose **Suppress the step that makes it**.
2. The step is no longer calculated. The status bar says, for example, “”Extrude1” is suppressed, and so are 2 steps that build on it” or, for exactly one, “”Extrude1” is suppressed, and so is 1 step that builds on it”.

What then holds:

- **Following steps:** Steps that build on the suppressed step are not calculated either. They count as suppressed because of that one step. Their message reads “This step builds on a suppressed step (Extrude1) and is therefore not computed.” Formulas do not count here.
- **Bodies:** Bodies that a suppressed step makes disappear from the view and from the browser.
- **The signs:** A suppressed step has a dashed border, pale text and a small sign, a crossed-out circle. If you point at it, the hint text says “suppressed” or “suppressed because Extrude1 is suppressed”. The sign says it without colour, too. In the browser the sketch has the same sign.
- **Opening:** A suppressed step cannot be opened. The status line says “”Extrude1” is suppressed. Stop suppressing it, then it can be opened.” For a following step it says “”Sketch2” is not computed because Extrude1 is suppressed. Stop suppressing it, then it can be opened.”
- **Saving:** The suppression is stored in the file. It stays when you close the file and open it again.

**How to stop suppressing:** Right-click the step that is suppressed itself, then **Stop suppressing**. The status bar says “”Extrude1” is computed again”. A following step that still needs another suppressed step stays suppressed.

### The rollback marker

The **rollback marker** is a thin vertical bar with a small head in the timeline. As long as you have not rolled anything back, it stands at the very end. Steps **before** the marker are calculated. Steps **behind** it are not. That way you see the part as it was after an earlier step.

Figure 90<!--abb:koerper-zeitleiste-marke--> shows a timeline with suppressed steps and the marker. The numbers in the picture: 1 a suppressed step, 2 the step that follows it, 3 the rollback marker, 4 a step behind the marker, 5 the position.

![The timeline with a suppressed step, the step that follows it, and the rollback marker](bilder/koerper-zeitleiste-marke.png)

**How to move the marker with the mouse:**

1. Press the left mouse button on the marker. The pointer becomes an arrow pointing left and right.
2. Drag the marker between two steps. A dashed bar shows where it lands.
3. Let go of the mouse button. The marker jumps to that place. With **Esc** before you let go you cancel the drag. If you let go at the old place, nothing happens.

**How to move the marker with the keyboard:**

1. Reach the marker with **Tab**.
2. Press the arrow left or right (also up or down). The marker moves one step. **Home** puts it at the start, **End** at the end. Every key press is one step for undo.

**Or with the menu:** **Roll back before this step** puts the marker before the chosen step. **Marker to the end** puts it at the end.

All three ways work only while no sketch is open and no dialog is running. Otherwise the marker stays where it is, and the status bar names the reason (see below).

What then holds:

- **The position:** On the right of the timeline, “Position: step 2 of 6” counts how many steps are calculated. The status bar says “Rolled back: 2 of 6 steps are computed” or, at the end, “All steps are computed”.
- **The steps behind the marker:** They look like suppressed steps, with another sign: an arrow back to a bar. The hint text says “rolled back, behind the marker”. Their bodies disappear from the view and the browser.
- **Opening:** A step behind the marker cannot be opened. The status line says ““Extrude3” is behind the rollback marker. Move the marker further, then it can be opened.”
- **New steps:** A new sketch or extrusion is made **at the marker**, that is in front of the step the marker stands before. It is calculated. The marker stays before the step it stood before. Everything behind stays rolled back. A new extrusion can only take bodies that exist before the marker.
- **Deleting:** If you delete the step the marker stands before, it moves to the next step. If there is none, it goes to the end.
- **Saving:** The marker is stored in the file, like the suppression.

> [!NOTE]
> Rolling back and suppressing change nothing about your steps. They only switch the calculation off. You can undo both at any time, also with undo.

### Playing the timeline

**Your goal:** You want to watch how the part came into being, step by step.

To the left of the position, at the end of the timeline, sits the **playback bar**. It moves the rollback marker; the steps stay as they are. The buttons from left to right:

| Button | What it does |
|---|---|
| **To the start** | puts the marker before the first step |
| **One step back** | moves the marker one step towards the start |
| **Play** or **Pause** | lets the marker run on by itself, step by step, or stops it |
| **One step forward** | moves the marker one step towards the end |
| **To the end** | puts the marker at the end |
| **Speed** (“1×”) | changes the speed: 1×, 2× and 0.5×. At 1× a step takes 0.8 seconds. |

A button that cannot do anything is pale and says so: at the start **To the start** and **One step back** are pale, at the end **One step forward** and **To the end**.

Figure 91<!--abb:koerper-zeitleiste-wiedergabe--> shows the bar with a rolled-back marker. The numbers in the picture: 1 To the start, 2 Play, 3 Speed, 4 the rollback marker.

![The playback bar to the left of the position, the marker stands before the fourth step](bilder/koerper-zeitleiste-wiedergabe.png)

**How playback runs:**

1. Press **Play**. If the marker stands at the end, playback begins at the start. Otherwise it runs on from where the marker stands.
2. HalfCube builds one step after the other. The body grows in the view, and the status bar names the step (“Playing: step 3 of 6 (Extrude1) · Esc cancels”). The button is now **Pause**.
3. Playback ends by itself at the end of the timeline (“Playback finished: all 6 steps computed”). If a step fails, it stops at that step and says so (“Playback paused: “Extrude2” has failed”).
4. With **Pause** the marker stays where it is. With **Esc** you cancel: the marker jumps back to where it stood before the playback.

**Sketches and construction geometry in the playback:** A sketch whose eye is closed shows in the view as soon as the marker has passed it, and stays until the first step that uses it (for example the extrusion) is built. If no later step uses the sketch, it vanishes with the second following step. The same goes for construction planes, axes, points, coordinate systems and 3D curves. This is display only: the eyes and the document do not change, no undo step is made, and the camera does not move. The single-step buttons show the same until you press **Esc**, open a sketch or move the marker otherwise. After pause, with **Esc** and at the end the stored state of the eyes applies again.

**Long timelines:** If the marker leaves the visible area of the timeline during playback, the timeline pages on so that the marker stays visible. It does not follow every step. If you have scrolled the timeline yourself and playback is stopped, nothing jumps back.

**Undo:** A whole playback is **one** step for undo (**Ctrl + Z**), made when it ends. If the marker ends where it began, none is made. After **Esc** neither. Every press of a single-step button is a step for undo of its own, just like the arrow keys at the marker.

While a sketch is open or a dialog is running, the buttons are pale and name the reason. Playback is not part of the document: neither the speed nor the run is saved.

> [!NOTE]
> The Space bar does not start playback. It is reserved for “Repeat last action” (see section 9.1). Focus the marker and press **Enter**, or use the button.

### Reordering steps

**Your goal:** A step should be built earlier or later, for example a second, independent sketch at the start.

This only works **while the marker stands at the end**. If it stands elsewhere, no drag begins, and the status bar says: “Move the marker to the end (menu: “Marker to the end”), then steps can be reordered.” It does not work either with a sketch open or a step running.

**With the mouse:**

1. Press the left mouse button on a step and drag it more than a few pixels sideways. A dashed gap stays in its place, and a copy of the step hangs at the pointer.
2. Between the steps a blue line with two small cross bars shows where the step goes. The status bar says it in words (“Releasing puts “Sketch3” at the start.”).
3. Let go of the mouse button. The step stands in the new place, and the status bar says “”Sketch3” moved · recomputed from “Sketch3””. **Esc** before you let go cancels the drag.

**With the keyboard:** Go to the step with Tab and press **Alt + Left arrow** or **Alt + Right arrow**. The step moves one place, with the same rules as dragging. The focus stays on the step.

**What does not work:** A step may never stand before something it builds on, and nothing may stand after a step that builds on it. A formula that uses a value of another step counts as building on it. Where that would be so, the line turns **red**, a warning sign appears, and a box gives the whole sentence, for example “”Extrude4” builds on “Sketch3” and cannot stand before it.” or “”Extrude4” builds on “Sketch3”, so “Sketch3” cannot stand after it.” If you let go there, nothing changes, and the step that is in the way blinks once. The same sentence is in the status bar.

Figure 92<!--abb:koerper-zeitleiste-umordnen--> shows “Extrude4” being dragged in front of “Sketch3”: red line, warning sign and sentence.

![A step is dragged in front of what it builds on: red line and the whole sentence](bilder/koerper-zeitleiste-umordnen.png)

**Undo:** Every reordering is **one** step for undo. HalfCube builds the bodies again in the new order. What lies before the first moved step is not computed again.

Several chosen steps that stand next to each other (see below) and a whole group move as one block.

### Grouping steps

**Your goal:** You want to put several steps under one name and make the timeline shorter, for example “Base plate” for a sketch and an extrusion.

1. Choose the steps. **Shift + click** chooses all steps from the chosen one to the one you click, **Ctrl + click** adds or removes a single one. The chosen steps have a blue frame.
2. Press **Ctrl + G**, or open the menu of a chosen step and choose **Group**.
3. If the display of groups is off (the default), HalfCube switches it on and says so in the status bar (“Show groups in the timeline” was switched on (Settings › Display) so that you can see the group). The group appears as a **framed strip** like a sketch with its plus: a stack symbol in front, the name in bold and the number of steps. The name field is open, the suggestion (“Group1”) is selected. Type the name and press **Enter**.

Only steps that stand **next to each other** in the timeline work. Otherwise the menu entry **Group** stays pale and names the reason, and **Ctrl + G** says it in the status bar: “Grouping only works with steps that stand next to each other in the timeline: between “Sketch1” and “Sketch2” stands “Extrude1”.” A step can be in one group at most. The name follows the rules of step names (not empty, at most 64 characters, not twice; not the name of a step either).

**Unfolding:** The **plus** at the edge of the strip shows the steps of the group, the **minus** hides them. A double-click on the name does the same, and so does Enter on the focused strip. The name and the number always stay visible, also when the timeline shows icons only. Whether a group is unfolded is not part of the document: a new group is unfolded, an opened file shows its groups folded.

Figure 93<!--abb:koerper-zeitleiste-gruppe--> shows two groups. The numbers in the picture: 1 the number of steps of a folded group, 2 an unfolded group with its steps; the minus that folds it is framed.

![Two groups in the timeline: one folded, one unfolded](bilder/koerper-zeitleiste-gruppe.png)

**A failure in a folded group:** If a step in it has failed, the strip has a red frame and a red dot. The hint text names the group and the step with its reason. If you unfold it, only the step itself is red.

**The marker in a group:** The marker can stand between the steps of an unfolded group. With a folded group it stands behind the strip, and the strip counts “1 of 2”.

**The menu of a group** (right-click, menu key or **Shift + F10** on the strip): **Rename** (**F2**), **Fold group** or **Unfold group** and **Ungroup**. Ungrouping only dissolves the strip; the steps stay as they are.

**Undo and reordering:** Grouping, renaming and ungrouping are **one** step for undo each and compute nothing again. The steps of a group can be reordered **inside** the group. A step cannot leave the group or go between the steps of another (“”Extrude4” belongs to the group “Sheet” and cannot leave it. Ungroup to put the step elsewhere.”). You drag or move (Alt + arrow) a whole group by its strip as a block. A new step made at the marker in the middle of a group belongs to the group. If you delete all steps of a group, it disappears.

### When an action is not possible or does not work

While a sketch is open or a dialog such as **Extrude** is running, HalfCube does not change the steps. The menu shows the entries grey (see above). The same holds when you use the keyboard or the marker. Then no error message appears, only a warning line in the status bar:

- **Del** asks nothing and deletes nothing. The status bar names the reason, for example “Finish the open sketch first.” or “Confirm or cancel the running step first.”
- The **rollback marker** cannot be dragged and cannot be moved with the arrow keys, Home or End. The mouse pointer shows a prohibition sign there. The hint text at the marker names the reason. An attempt to move it shows the reason in the status bar too.

Figure 94<!--abb:koerper-aktion-nicht-moeglich--> shows this with a sketch open. The hint text at the marker and the status bar name the same reason. The prohibition sign next to the marker is the mouse pointer.

![With a sketch open the status bar gives the reason, the marker shows the not-allowed sign and its hint](bilder/koerper-aktion-nicht-moeglich.png)

Finish the sketch, or confirm or end the dialog, and then try again. The document stays as it was.

A message with a code from `HC-MAIN-027` to `HC-MAIN-030` or from `HC-MAIN-032` to `HC-MAIN-035` appears only when an action really fails. Even then the document stays unchanged. Section 21.4 explains the messages.

## 9.12 Failed steps

Sometimes a step cannot be calculated. This happens, for example, when you change a sketch that an extrusion is built on. HalfCube then leaves the step in the timeline and **marks** it. It does not disappear, and HalfCube guesses nothing. The body stays at the state of the last step that still worked.

**How you see it:**

- **In the timeline:** The symbol of the step is **red**, and a **red dot** sits at its corner. An extrusion also carries a **red frame**. Figure 79<!--abb:flaeche-fehlt--> in section 8.6 shows a marked sketch. If you point at the step with the mouse, the reason appears in the hint text. You also find it in the browser and in the status bar.
- **In the browser:** A **red warning triangle** stands beside the row. If you point at it, the **reason** appears there. If the step builds on another failed step, the cause follows, for example “Cause: Extrude1”. That is the step you have to repair first.
- **In the status bar:** At the bottom it says in red how many steps are affected, for example “1 problem in the timeline” or “2 problems in the timeline”. A click on it opens a list of all affected steps with reason, code and details.
- **The whole message of one step:** The hint text shows the reason but cannot be copied. Right-click the red step in the timeline (or the red body row in the browser) and choose **Show error**. A window opens with the name of the step, the reason and the code (for example `HC-STEP-REFERENCE_LOST`). The details are already unfolded. **Copy** puts the whole message on the clipboard: headline with code, details, program version and time. A double-click on the step opens its dialog instead, so the entry is only in the menu.

The status bar counts errors and **warnings** together. A step with a warning works, but left something out or aligned something again (see section 8.6). In the browser it carries a warning triangle in the warning colour (a yellow or brown tone depending on the colour theme), not in red. In the timeline the same small triangle sits at the corner of its symbol. For it too the reason appears in the hint text when you point at it in the timeline or in the browser. An example is the plane built beyond the end of a curve (see section 9.30). A construction step with a warning or an error does not mark the body it refers to.

**Common reasons and what to do:**

| Message | What it means | What you do |
|---|---|---|
| The chosen profile no longer exists in the sketch because its shape changed. | The sketch changed so much that the area does not exist any more. | Double-click the extrusion and click the area again (section 9.8). |
| The sketch has no closed area that can be extruded. | The lines of the sketch no longer enclose an area. | Open the sketch and close the shape again. |
| The sketch cannot be solved this way: a constraint or pattern asks for something that cannot be computed in this form … Involved: … (`HC-STEP-SKETCH_UNSUPPORTED`) | The sketch contains something that HalfCube does not calculate this way, for example “Tangent” between two lines or one mirror image of two different elements. Only this sketch step fails. HalfCube keeps calculating the steps that do not build on it. | Open the sketch. Remove or change the constraints, patterns and mirrors that are named. |
| The face, edge or corner this step refers to no longer exists at this point of the timeline because an earlier step removed it. (`HC-STEP-REFERENCE_LOST`) | An earlier change dissolved the face. | For a sketch: **Choose sketch plane again** (section 8.5). Otherwise: **Choose again** in the menu of the step, or double-click the step (section 9.9). |
| An earlier step cut the chosen face, edge or corner into several pieces, so it is not clear which one is meant. (`HC-STEP-REFERENCE_AMBIGUOUS`) | Several pieces of the earlier face are left. HalfCube picks none by itself. | As above: choose the piece that is meant (section 9.9). |
| This step builds on a suppressed step (…) and is therefore not computed. | The step named is suppressed. This is not an error, the step is just not calculated. | Stop suppressing the step named (section 9.11). |
| The chosen face is not flat. | Sketches and extrusions need a flat face. | Choose a flat face. |
| This step builds on a step that failed. | An earlier step is the cause. | Repair the step named as the cause. |
| This step was not computed: the engine crashed on it at the last attempt. Change its values or suppress it; changed values are computed again. “Recompute all” in the “Modify” group tries it again with the old values. (`HC-STEP-STEP_CRASHED`) | The engine crashed while computing this step. HalfCube left it out when rebuilding. | Change its values, suppress it or choose **Recompute all** (see section 9.50). |
| The new part does not touch the body … / lies entirely inside the body … | see section 9.5 | Change the result or the direction. |
| The geometry kernel could not compute this step. / The result of this step is geometrically invalid and was not used. | The result is not a valid body. | Change the distance or the shape of the sketch. If that does not help, report the error (section 21.6). |
| The result of this step does not match the sketch … | HalfCube checks every result. This one does not agree with the sketch. | as above |

You find all messages, with more help, in section 21.4.

Once you have removed the reason, HalfCube recalculates all steps. The mark disappears by itself.

## 9.13 Body transparency

**Your goal:** You want to look through a body, for example to check something behind it or inside it.

1. **Right-click** the body, in the view (on the body, a face or an edge) or in the browser (on the row of the body or of the component).
2. A small menu opens with the entry **Transparency** and the current value. Beside it stands the block with the slider (see Figure 95<!--abb:koerper-durchsichtig-->).
3. Drag the **slider**. The view shows the body at once as transparent as you set it. Or click a **quick step**: **0 %**, **25 %**, **50 %** or **75 %**.
4. Take the value by closing the menu: with **Enter**, with a click beside it or with a quick step.

![Transparency: slider and quick steps in the menu of the body](bilder/koerper-durchsichtig.png)

With **Esc** you discard the value. The old value then comes back. While the menu is open, nothing is stored. The note under the slider says so: “Preview: nothing taken yet. When the menu closes the value applies, Esc drops it.”

**The values:**

- The slider goes from **0 to 90 %** in steps of **5 %**. With the arrow keys you move in steps of 5, with Page Up and Page Down in steps of 10, with Home and End to the ends.
- **0 %** means opaque. This is the **default**.
- There is no number field. The slider and the quick steps are enough.

**Which bodies it affects:**

- If you click a body, the value applies to it.
- If the body is part of a **selection of several bodies**, the value applies to all selected bodies. If they have different values, the slider shows “mixed”. The note then names all values.
- For a **component**, the value applies to all its bodies, at every place it is inserted. A component bundles bodies that belong together. A single part lies in the component “Part”.

**What else you should know:**

- The change is **one step** for undo. If you set the same value again, nothing happens.
- The value is **stored in the project**.
- In the browser, a **drop** with the percentage before the eye shows that a body is transparent. A collapsed row that contains transparent bodies shows only the drop. Its hint text is “Contains transparent bodies”.
- A body with a **smooth appearance that is not metallic** (metallic at most 5 %, roughness at most 20 %) looks like **glass** when it is transparent: it mirrors, and its cut edges show. Every other body becomes evenly translucent (see section 14.4).
- **Transparency never changes what you can select.** A click hits a transparent body just like an opaque one (see section 12.6).
- If you only want to look through all bodies for a moment, you need no transparency. Hold the right Alt key (see section 10.8).
- If another change or a dialog is running at the moment, the status line says: “Not done: another change or a dialog is in progress · try again in a moment”.
- A right-click in the **view** does not open the menu while a sketch is open or a command is running.

**To make all bodies opaque at once:**

1. In the view bar, click the button **Display**. The menu opens.
2. At the very bottom, choose **All opaque**.
3. Every see-through body is now at 0 %. This is **one step** for undo.

If no body is see-through, the entry is grey. The hint text then says “No body is see-through”. Otherwise it says “Sets every see-through body back to 0 % transparency, in one step”. The entry is a switch for your work. It is not a setting and not a start value.

**Hiding a body:** In the browser, click the **eye** on the row of the body (or select the row and press V). A hidden body is not drawn and cannot be selected in the view. A selection that contained it loses it. It stays in the model: every step that builds on it keeps calculating, it stays in the bill of materials, and the **Export** dialog names it with the addition **hidden** and offers it like any other body. Every click on the eye is **one step** for undo. The state is **saved with the file**. A hidden body keeps its transparency, which applies again as soon as you show it.

## 9.14 The functions of the group “Create” at a glance

**Extrude** alone does not get you far. HalfCube can make and change bodies in many ways. This section shows what there is and where to find it.

In the tab **Body**, the group **Create** has four buttons: **Sketch**, **Extrude**, **Revolve** and **Hole**. All other functions are in the **group menu**. That is the small arrow under the group name (see section 3.3). Figure 96<!--abb:erstellen-menue--> shows the opened menu.

![The menu of the group “Create” with the other functions](bilder/erstellen-menue.png)

The table lists the functions of the group in this order. **Extrude**, **Revolve** and **Hole** have a button of their own. The menu holds the functions from **Sweep** on:

| Function | What it does | Section |
|---|---|---|
| **Extrude** | Pulls a sketch area or a flat body face into height. | 9.1 and 9.16 |
| **Revolve** | Turns sketch areas about an axis. | 9.17 |
| **Hole** | Cuts holes with or without a countersink. | 9.18 |
| **Sweep** | Pulls sketch areas along a curve. | 9.19 |
| **Loft** | Joins several sections into one body. | 9.20 |
| **Box**, **Cylinder**, **Sphere**, **Torus** | Puts a basic body on a plane without a sketch. | 9.21 |
| **Coil** | Lays a wire as a helix or a flat spiral. | 9.22 |
| **Pipe** | Pulls a round, square or hollow cross-section along a path. | 9.23 |
| **Pattern** | Copies bodies in rows, in a circle or along a path. | 9.24 |
| **Mirror** | Mirrors bodies at a plane. | 9.25 |
| **Rib**, **Web** | Puts walls along curves onto a body. | 9.26 |
| **Emboss** | Puts sketch areas raised or engraved onto body faces. | 9.27 |
| **Thread** | Puts a standard thread on a round face. | 9.28 |
| **Thicken** | Turns faces of a body into a volume. | 9.29 |

A group of its own, **Construct**, creates auxiliary planes, axes and points (see section 9.30). Files from other programs come into the document with **File › Import…** (see section 14.9). The tools that change an existing body are in the group **Modify** (see section 9.32). **Change parameters** is in its group menu (see chapter 7).

If one of these functions was your last command, the **Space bar** starts it again (see section 3.3).

## 9.15 How the dialogs are built

**Your goal:** You want to understand once how all the functions work. After that you find your way in every one of them.

Every function opens a small window in the view, the **dialog**. It looks similar everywhere, like the **Extrude** dialog in section 9.1. It has four parts:

1. **The selection** is at the top. It has rows such as “Areas”, “Axis” or “Path”. As long as nothing is chosen, a row shows grey text, for example “No axis chosen”. A hint above the view says what to click. You click it in the view. HalfCube highlights what a click would take. With a multiple choice, a click on something already chosen takes it out again.
2. **The fields** follow. They work like the field **Distance** (see section 9.4): you can add a unit and type a formula. Lengths start at **10 mm**. The start value is selected when the dialog opens; the first number you type replaces it.
3. **The result** comes next. It says what the part becomes (see below).
4. **OK** and **Cancel** are at the bottom.

**The preview.** The new body appears in the view at once and follows every entry. If the values do not work, a box with the short headline **No preview possible** and a code appears under the dialog. You see the reason under **Show details**. Then change the values or the selection.

**The message under the dialog.** The box has four parts: a short **headline** that says what did not work, the **code** behind it, the arrow **Show details** and the button **Copy**. The **reason** is the first paragraph behind the arrow. **Copy** takes the whole message with you, even while the details are folded (see section 21.1). The room for the box stays free under the dialog from the start. So nothing jumps when a message comes or goes.

**Is the window low?** The dialog never grows taller than the view. If the room is not enough, the rows in the middle scroll. The title with the red close button at the top and the buttons **OK** and **Cancel** at the bottom stay in place. The scroll bar lies over the rows at the right edge of the dialog. It takes no room, so nothing shifts. If you unfold the details of a message and they reach past the bottom edge of the view, the box grows upwards over the lower part of the dialog. Its details then scroll inside it.

**OK and Cancel.** **OK** takes the function as **one step** in the timeline and as one step for undo. **Enter** does the same. **Cancel** and **Esc** discard everything. The document stays unchanged. **OK** is off while something is missing. A line in the dialog tells you what.

**Changing later.** A double-click on the step in the timeline or on the body in the browser opens the dialog again with the old values (see section 9.8).

**The sketch disappears.** If **Extrude**, **Revolve**, **Sweep** or **Loft** use areas of a sketch, HalfCube hides that sketch (see section 9.7).

### The result: new body, join, cut, intersect

The row **Result** has up to four choices:

| Choice | Effect |
|---|---|
| **New body** | The part becomes a body of its own with its own entry in the browser. |
| **Join** | The part is merged into **one** chosen body. |
| **Cut** | The part is taken away from **one or more** chosen bodies, like a milling tool. |
| **Intersect** | Of the chosen bodies only what lies in the part is left. |

With **Join**, **Cut** and **Intersect** you choose below the bodies the part works on. In this manual they are called the **target body**. The row is called **Body to join to** with **Join** and **Bodies it acts on** with **Cut** and **Intersect**. Figure 97<!--abb:dialog-ergebnis--> shows the row **Result** with **Join** and below it the row **Body to join to**. You click the body in the view or in the browser. With **Cut** and **Intersect** further clicks add more bodies. A click on a chosen body takes it out again. Without a chosen body **OK** is off.

These functions have the row **Result**: **Extrude**, **Revolve**, **Sweep**, **Loft**, **Box**, **Cylinder**, **Sphere**, **Torus**, **Coil**, **Pipe**, **Pattern**, **Mirror** and **Thicken**. **Hole** and **Thread** always cut into a body. **Rib** and **Web** are always merged with the body.

![The row “Result” with the four choices and the row for the target body](bilder/dialog-ergebnis.png)

### As a new component

Below the row **Result** there is the box **As a new component**. It gives the new body a **component** of its own right away (see section 9.52).

1. Choose **New body** as the result.
2. Tick **As a new component**. The **name** appears to its right. You can change it.
3. Click **OK**.

The component is made below the active component. The step goes into it, and so do the sketches that only this step needs. All of it together is **one** step for undo. The component you are working in stays active.

The box is in every dialog that can make a new body. If it is greyed out, the tooltip says why:

- **Join**, **Cut** and **Intersect** make no new body. The same goes for **Move/Copy** and **Align** without a copy.
- When you **change** a finished step, HalfCube moves nothing. You do that in the browser (see section 9.52).

When you **split** a body, only the pieces split off go into the new component. The body itself stays where it is.

### When a reference is lost

You have chosen an axis or a face, for example. An earlier step in the timeline then changes the body, and the axis or face no longer exists. The step turns red. The field in the dialog says **Reference lost** and has the button **Choose again**. HalfCube never chooses something else by itself. Click the new face, axis or edge in the view and confirm with **OK**. The procedure is the one described in section 9.9. If an earlier step took a whole body out of the result, the field says so in its own words (see section 9.32).

## 9.16 Extrude: more options

**Your goal:** You want more than a plain extrusion: two directions, an end at a face, slanted walls or several areas at once.

Besides the fields from sections 9.1 to 9.5, the **Extrude** dialog has these options. They apply to **areas of a sketch**. A body face does not have them.

**Direction.** The row has four choices:

| Choice | Effect |
|---|---|
| **One side** | As in section 9.3. |
| **Symmetric** | As in section 9.3. The row is then called **Total thickness**; the value counts for both sides together. |
| **Two sides** | The area grows in both directions, each with its own value. The rows **Distance** and **Taper** then have two fields side by side. Above them you see **Side 1** and **Side 2**. Both distances start at 10 mm. Each side has its own **Taper**. |
| **Up to object** | Instead of a distance you choose an origin plane, a construction plane or a flat body face. The extrusion ends on it. |

With **Up to object** you click the target in the view. As long as it is missing, the dialog says: “Choose the plane or face to extrude up to.”

Figure 98<!--abb:dialog-extrudieren-zwei-seiten--> shows **Two sides** with two distances and two tapers.

![Extrude with “Two sides” and taper](bilder/dialog-extrudieren-zwei-seiten.png)

**Taper.** The field leans the side walls by an angle. It lies between −90° and 90°, both values excluded. A positive angle makes the area narrower along the extrusion. The start value is 0°. If the value is outside, the field says: “Taper must be between -90° and 90°.” Under the field stand the slider and both limits of the taper for the chosen area (see section 9.32, “Largest value and slider”). With **Two sides** a line for side 1 and one for side 2 stand there, without a slider. A face as input has no taper. If the angle is too large, the profile closes before the extrusion reaches its distance. The step in the timeline then reports: “The taper closes the profile before the extrusion reaches its distance. Make the angle or the distance smaller.” If side faces cannot be tilted accurately enough, the message reads: “These side faces cannot be tilted by the angle accurately enough (…). Choose a smaller angle, or change the profile.”

**Start offset.** The extrusion starts moved by this distance along the sketch normal. A negative value moves it against the normal. The start value is 0. This lets you start the extrusion 5 mm above the sketch, for example.

**Several areas.** If you hold **Shift** or **Ctrl**, you add more areas **of the same sketch**. In the same way you take an area out again. At most 5000 areas are possible. Of these, at most 256 may touch each other, that is, so that each one touches the next. Areas that do not touch do not count here. If you pick the 5001st area, the status line says: “An extrusion takes at most 5000 areas. Make a second extrusion for more areas.” If more than 256 areas touch each other, the extrusion is not built. The message reads, for example: “300 of the chosen areas hang together; one extrusion joins at most 256 areas that touch each other. Spread them over several extrusions, or remove the lines between them. Areas that do not touch do not count here.” The more areas touch each other, the longer the calculation takes.

**Cut and Intersect.** The row **Result** also offers **Cut** and **Intersect** (see section 9.15). With **Cut** the extrusion mills a pocket or a hole into the chosen body.

## 9.17 Revolve

<!--clip:revolve-->

**Your goal:** You want to make a round body from a sketch, for example a shaft, a bowl or a ring.

With **Revolve**, HalfCube turns closed areas of a sketch about an **axis**. The axis is a line of the sketch, a straight edge or a construction axis. It lies in the plane of the sketch **or runs parallel to it**, at a distance. An axis beside the plane makes a tube: every point of the area stays as far from the axis as it is in the sketch from the line the axis falls onto in the plane, plus the distance of the axis from the plane. Seen from above onto the plane, the area must lie entirely on one side of that line. HalfCube refuses an axis that is tilted against the plane.

How to revolve:

1. Draw a sketch with at least one closed area. Next to it, draw the line to turn about.
2. In the tab **Body**, group **Create**, click **Revolve**.
3. Click the areas that should turn. You add more areas **of the same sketch** with a click. A click on a chosen area takes it out again. HalfCube refuses areas of another sketch.
4. Click the **axis**.
5. Set the row **Revolution** (see the table).
6. Choose in **Result** what the part becomes (see section 9.15).
7. Click **OK**.

Figure 99<!--abb:dialog-drehen--> shows the **Revolve** dialog.

![The “Revolve” dialog with areas, axis and angle](bilder/dialog-drehen.png)

| Choice in the row Revolution | Effect |
|---|---|
| **Angle** | The areas turn by the **angle**. It starts at 360°. The sign gives the direction (right-hand rule about the axis). The angle must not be 0. |
| **Full** | A full turn of 360°. |
| **Symmetric** | The **total angle** is split in half over both sides of the sketch plane. |
| **Two sides** | **Angle** for one direction, **Angle back** for the other. Together at most 360°. |

With **Full** there is no angle field. With **Symmetric** the field is called **Total angle**. **Angle back** appears only with **Two sides**.

Messages you may see: “Both angles together must be at most 360°.” – “Choose the axis the areas turn about first.” – “This area belongs to another sketch. A revolution turns areas of one sketch.” – “The axis must lie in the plane of the areas or run parallel to it.” (the axis is tilted against the plane).

## 9.18 Hole

<!--clip:hole-->

**Your goal:** You want to drill holes into a body, also with a countersink or as a tap drill for a thread.

A **Hole** always cuts into a body. In **Placement** you first say **where** to drill:

- **Sketch:** You click circles or arcs of a sketch. Every chosen circle gets a hole at its centre. It goes from the sketch plane into the body.
- **Face:** You click a flat face and then two of its straight edges. The fields **Distance 1** and **Distance 2** say how far the centre of the hole lies from the two edges. Both start at 10 mm. The hole goes into the body against the outer side of the face.

How to drill:

1. In the tab **Body**, group **Create**, click **Hole**.
2. In **Placement** choose **Sketch** or **Face** and click what is asked for.
3. With **Placement** **Sketch**, choose the body in the row **Body to drill into**. With **Face** there is no such row: the hole goes into the body the face belongs to.
4. In **Type** choose **Simple**, **Counterbore** or **Countersink**.
5. Set the size, the **End** and the other fields (see the table).
6. Click **OK**.

Figure 100<!--abb:dialog-bohrung--> shows the **Hole** dialog.

![The “Hole” dialog with placement, type and end](bilder/dialog-bohrung.png)

| Field | Meaning |
|---|---|
| **Size** | A metric size such as M6 (M1.6 to M36). It fills in the diameter and the countersink from the tables. Without a size you type the **Diameter** yourself. It starts at 10 mm. |
| Slider under the **Diameter** | Sets the diameter, from 0 to a round number above the start value. A hole has no computed maximum, so the line with **max.** is left out. |
| **Clearance** | How much room the hole has for the screw: **Fine**, **Medium** (default) or **Coarse** by ISO 273. |
| **Thread** | The tick **For a thread (tap drill)** takes the tap drill (nominal size minus pitch) instead of the screw hole and adds a cosmetic thread of that size. You need a size from M1.6 to M36 for it. |
| **Pitch** | Only with the tick **For a thread (tap drill)**: the coarse pitch or a fine pitch of the size. The tap drill follows it. |
| **End** | **Blind** with a **Depth** (starts at 10 mm) or **Through all** the body. |
| **Drill point** | The tick **With a cone at the end** lets a blind hole end in a point. The **Point angle** lies between 0° and 180°; the default is 118°. |
| **Counterbore diameter**, **Counterbore depth** | For the **Counterbore**. It must be wider than the hole and less deep. |
| **Countersink diameter**, **Countersink angle** | For the **Countersink**. The angle starts at 90° and is below 180°. |

Figure 101<!--abb:dialog-bohrung-gewinde--> shows the dialog as the tap drill for a thread: size M12, the tick **For a thread (tap drill)** and the fine pitch 1.25 mm. The **Diameter** follows the pitch. It is 10.75 mm; with the coarse pitch of 1.75 mm it would be 10.25 mm.

![The “Hole” dialog as a tap drill for a thread: size M12, fine pitch 1.25 mm](bilder/dialog-bohrung-gewinde.png)

The dialog shows only the rows that fit your choice. **Clearance** is missing as long as the tick **For a thread (tap drill)** is set. **Depth** and **Drill point** exist only for **Blind**, and the **Point angle** appears only with the tick **With a cone at the end**. The rows of the countersink are added for the **Counterbore** and the **Countersink**.

Messages you may see: “The counterbore must be wider than the hole.” – “A thread needs a size from M1.6 to M36.” – “That is not a circle or an arc. A hole goes at the centre of a circle or an arc.”

## 9.19 Sweep

**Your goal:** You want to pull an area along a curve, for example a profile along a handrail.

With **Sweep**, HalfCube pulls closed areas of a sketch along a **path**. The path consists of curves of a sketch, edges of a body or a 3D curve (see section 9.30). The areas lie where the path begins.

1. Draw the profile as a closed area. Draw the path as a curve, for example in a second sketch.
2. In the group menu of **Create**, click **Sweep**.
3. Click the **areas**.
4. Click the curves of the **path** one after the other. Each must join the next at one end. A click on a chosen piece takes it out again.
5. Set the fields (see the table).
6. Choose in **Result** what the part becomes and click **OK**.

Figure 102<!--abb:dialog-entlang-pfad--> shows the **Sweep** dialog.

![The “Sweep” dialog with areas and path](bilder/dialog-entlang-pfad.png)

| Field | Meaning |
|---|---|
| **Orientation** | **Follows the path**: the area turns with the path. **Keeps direction**: the area keeps its direction in space. |
| **Twist** | The angle by which the area turns from the start to the end of the path. It starts at 0°. The field exists only with **Follows the path**. |
| **Scale** | The size at the end relative to the start. The start value is 1. The value must be greater than 0. |

Message: “That is not a piece of a path. Choose a curve of a sketch, an edge of a body or a 3D curve.”

## 9.20 Loft

**Your goal:** You want to join several sections into one body, for example from a circle to a square.

A **Loft** lays a body through several **sections** one after the other. A section is a closed area of a sketch. The first and the last may also be a **point**, namely a corner or a construction point.

1. Put the sections in separate sketches on different planes.
2. In the group menu of **Create**, click **Loft**.
3. Click the sections **in order**. The order is shown in the dialog. You must choose at least two.
4. Set the fields (see the table) and click **OK**.

Figure 103<!--abb:dialog-erhebung--> shows the **Loft** dialog.

![The “Loft” dialog with sections and guide](bilder/dialog-erhebung.png)

| Field | Meaning |
|---|---|
| **Start points** | If the sections have different numbers of corners, each needs a start point. For this you click a curve of the outline. The start point sits at its beginning. A second click removes it. From there HalfCube divides every outline by its length. |
| **Faces** | **Straight between the sections** makes straight instead of smooth transitions. |
| **Close** | **From the last section back to the first.** You need at least three sections for it, and none may be a point. |
| **Guide** | **Free**: the body runs smoothly through the sections. **Rails**: the outline follows one or two rails. **Centre line**: the sections follow a centre line. |

With **Rails** you click the curves of each rail one after the other. A 3D curve is a rail or a centre line too (see section 9.30). Every rail must touch every section. With **Click chooses for** you say which rail your next click is for. Message: “Choose a rail or set the guide to “Free”.”

## 9.21 Box, Cylinder, Sphere and Torus

**Your goal:** You want a simple body without a sketch, for example a block, a blank or a ball.

These four functions put a **basic body** on a **plane**. You do not have to draw a sketch.

1. In the group menu of **Create**, click **Box**, **Cylinder**, **Sphere** or **Torus**.
2. Click the **plane**: an origin plane, a construction plane, a plane of a coordinate system or a flat body face.
3. Set the sizes. They all start at **10 mm**.
4. Choose in **Result** what the body becomes and click **OK**.

Figure 104<!--abb:dialog-quader--> shows the **Box** dialog.

![The “Box” dialog with plane, centre and sizes](bilder/dialog-quader.png)

All four have the fields **Centre X** and **Centre Y**. They set the centre in the coordinates of the plane (start value 0). The body stands on the plane.

| Function | Sizes |
|---|---|
| **Box** | **Width**, **Depth** and **Height** |
| **Cylinder** | **Diameter** and **Height** |
| **Sphere** | **Diameter** |
| **Torus** | **Ring diameter** and **Tube diameter** |

For **Box** and **Cylinder** you choose between **One side** and **Symmetric** in the row **Direction**. **One side**: the body stands on the plane. A negative height goes against the normal of the plane. **Symmetric**: the field is then called **Total height**, and the height is split in half over both sides of the plane.

## 9.22 Coil

**Your goal:** You want a spring, a helix or a flat spiral as a body.

A **Coil** is a wire that runs from a plane about an axis. The **Diameter** counts to the centre of the wire. The wire must not reach the axis and must not touch itself.

1. In the group menu of **Create**, click **Coil**.
2. Click the **plane**. If needed, set **Centre X** and **Centre Y**.
3. Choose the **Type** (see the table) and set the values. The four types stand under each other in a list, all visible at once.
4. Choose the **Cross-section** and the **Wire size**.
5. Choose in **Result** what the part becomes and click **OK**.

Figure 105<!--abb:dialog-spirale--> shows the **Coil** dialog.

![The “Coil” dialog with type and cross-section](bilder/dialog-spirale.png)

| Type | These values count |
|---|---|
| **Revolutions + height** | **Revolutions** and **Height** |
| **Revolutions + pitch** | **Revolutions** and **Pitch** |
| **Height + pitch** | **Height** and **Pitch** |
| **Flat spiral** | **Revolutions** and the **Spacing per turn**. It lies in the plane and grows outwards. |

Start values: **Diameter** 10 mm, **Revolutions** 3, **Height** 10 mm, **Wire size** 1 mm. A coil has at most 100 revolutions. Fractions such as 2.5 are allowed.

- **Cone angle:** It starts at 0°. An angle between −89° and 89° turns the helix into a cone. The flat spiral does not have it.
- **Direction:** The tick **Against the plane normal** reverses the direction.
- **Cross-section:** **Circle**, **Square**, **Triangle outside** or **Triangle inside**. The **Wire size** is the diameter of the circle, the side of the square or the base and height of the triangle.

Message: “A coil has at most 100 revolutions.”

**Which plane works?** You can click an origin plane, a construction plane, a plane of a coordinate system or a **flat** face of a body from an earlier step. Otherwise the status line shows one of these messages:

- “This face is not flat. A coil can only stand on a flat face.”
- “This face belongs to a body that this step or a later one makes. Choose a face of a body from an earlier step.”

A single face of the groove of a modelled thread (flank, root, start or end) cannot carry a coil either. The calculation refuses it. A box then appears under the dialog with the headline “No preview possible” and the code `HC-COIL-REFERENCE_UNSUITABLE`. Under **Show details** the reason follows: “The coil cannot stand on this face: it belongs to the groove of a modelled thread (flank, root, start or end), and a single face of it does not define a plane. Choose a flat face, a construction plane or an origin plane.” In that case choose another flat face, for example the end face of the bolt.

## 9.23 Pipe

**Your goal:** You want a tube, a wire or a cable duct along a route.

A **Pipe** pulls a cross-section along a **path**. The path consists of curves of a sketch, of edges or of a 3D curve (see section 9.30). The cross-section sits centred on the beginning of the path.

1. In the group menu of **Create**, click **Pipe**.
2. Click the curves of the **path** one after the other. Each must join the next at one end.
3. Choose the **Cross-section**: **Circle**, **Square** or **Triangle**.
4. Set the **Diameter** (circle) or the **Side length**. The start value is 10 mm.
5. If needed, tick **Hollow** in the row **Inside**. The row **Wall thickness** then appears.
6. Choose in **Result** what the part becomes and click **OK**.

Figure 106<!--abb:dialog-leitung--> shows the **Pipe** dialog.

![The “Pipe” dialog with path, cross-section and wall thickness](bilder/dialog-leitung.png)

With **Hollow** the pipe is empty inside and open all the way. The **Wall thickness** counts on all sides and starts at 1 mm. If it is too large, nothing would be left of the hollow space. Then HalfCube says: “The wall thickness must be less than …, or nothing is left of the hollow space.” It names the limit.

A pipe uses no sketch areas. That is why it hides no sketch.

## 9.24 Pattern

<!--clip:pattern-->

**Your goal:** You want to copy a body or the work of a step several times: in rows, around an axis or along a curve.

1. In the group menu of **Create**, click **Pattern**.
2. In **Copy** choose what is copied: **Bodies** or **Steps**. With **Bodies** you click bodies as they are now. With **Steps** you click a face that a step made, such as a hole or an extrusion. HalfCube then copies that step and applies it again.
3. Choose the **Layout**: **Rectangular**, **Circular** or **Path**.
4. Choose the direction, the axis or the path and set the **Count** and the spacing or angle.
5. Choose in **Result** what the copies become and click **OK**.

Figure 107<!--abb:dialog-muster--> shows the **Pattern** dialog.

![The “Pattern” dialog with layout, count and spacing](bilder/dialog-muster.png)

The **Count** includes the source. It starts at 3. It must be a whole number of at least 2, or a formula that gives a whole number. The formula may also give 1: the pattern then copies nothing, and the step stays until the formula gives more again (see section 5.10). A pattern allows at most 1000 copies. If it would be more, HalfCube says, for example: “That would be 1500 copies; a pattern allows at most 1000.”

**Count and spacing.** The row **Count** has two fields side by side. Above them it says what the second field is: for the rectangular pattern and the path **Spacing** (from one place to the next) or **Total length** (from the first to the last place), for the circular pattern **Angle** or **Total angle**. For a rectangular pattern with **Between two**, the spacing is in the table **Progression** (see below). The row **Count** then has only one field.

| Layout | What you choose |
|---|---|
| **Rectangular** | **Direction 1** and, if you like, **Direction 2**. A direction is a line of the sketch, a straight edge or a construction axis. Plus **Count** and **Spacing** (starts at 10 mm) and, for the second direction, **Count 2** and **Spacing 2**. A negative spacing goes the other way. |
| **Circular** | An **Axis** (line of the sketch, straight edge or construction axis, the origin axes too), **Count** and **Total angle** (with **Between two**: **Angle**). The total angle starts at 360° and spreads the copies evenly all around. |
| **Path** | Curves as the **Path**, clicked one after the other. Plus **Count** and **Spacing**. The **Orientation** is **Identical** (the copies keep their direction) or **With the path** (the copies turn with it). A negative spacing measures from the end of the path. |

In **Spread** you choose what the spacing means: **Between two** (from one place to the next) or **Total** (from the first to the last place).

**Progression.** With **Progression**, the size, the spacing or the radius change evenly from the start to the end. It is a small table with the columns **Start** and **End** and a row for each value. It exists for the rectangular and the circular pattern, not for the path. For a rectangular pattern the heading reads **Progression · direction 1**.

- **Size:** in percent of the original, at least 1 %. The original stays as it is.
- **Spacing** (only for a rectangular pattern with **Between two**): The column **Start** holds the normal spacing from one place to the next. The spacing at the end must go in the same direction as at the start. If you leave it empty, it equals the spacing at the start.
- **Radius** (only for the circular pattern): The field under **Start** shows the measured distance of the source to the axis as long as you type nothing. If it is not measured yet, it shows “Original”. The field under **End** shows “as start” while it is empty. If the radius changes from the start to the end, a spiral results. The radius must not be negative.

**Leaving out single copies.** You can leave out single copies without changing the pattern. To do so, click a copy in the preview of the dialog. It is left out and only shows as a **dotted outline** in its place. A click on the dotted outline copies it again. The source itself always stays.

The row **Left out** is always in the dialog. It shows **None** or how many copies you have left out, for example “2 left out”. As soon as something is left out, the button **Copy all again** appears at the end of the row. It turns all left-out copies into copies again.

The last remaining copy cannot be left out, because a pattern without a copy does not exist. A click on it changes nothing, and the dialog says: “At least one copy has to stay.”

If the values change, what is left out stays where it still fits. If you type a smaller **Count**, the dialog remembers the left-out places that then drop away. If you type the count larger again, they are left out again. If you choose a different **Layout**, every place is filled again. If you remove the second direction, the left-out places of its rows drop away.

If the pattern with these values no longer fits the model, **OK** is off. The dialog then says: “With these values the pattern no longer fits the model. Check the objects, the direction and the left-out places.” Under it stands a box with the headline “This pattern is not possible” and the code `HC-PATTERN-INVALID`. The exact sentence of the check is only in the text that **Copy** copies.

## 9.25 Mirror

<!--clip:mirror-->

**Your goal:** You want to draw one half of a part and get the other half as a mirror image.

1. In the group menu of **Create**, click **Mirror**.
2. In **Mirror** choose **Bodies** or **Steps**. The choice works as in the pattern (see section 9.24).
3. Click the bodies or the face of the step.
4. Click the **Mirror plane**: an origin plane, a construction plane or a flat body face. You can also choose an origin plane in the dialog.
5. In **Result**: **New body** makes a body of its own from every mirror image. With **Join**, **Cut** or **Intersect** the mirror image works on the chosen target body (see section 9.15).
6. Click **OK**.

Figure 108<!--abb:dialog-spiegeln--> shows the **Mirror** dialog.

![The “Mirror” dialog with bodies and mirror plane](bilder/dialog-spiegeln.png)

Messages: “That does not fit here. Choose an origin plane, a construction plane or a flat face.” – “This face is not flat and cannot be a mirror plane.”

## 9.26 Rib and Web

**Your goal:** You want to put a thin wall on a body that follows a line, for example a reinforcement in a shell.

**Rib** and **Web** put a wall along **open** curves. The curves come from a sketch, or they are edges. You can also choose a curve that a sketch **projects** from a body (see section 8.7): it appears in the view while the dialog is open, and a click chooses it. If the sketch no longer projects the curve (for example because the body changed), HalfCube reports at the step that the projected curve is gone. The wall grows up to the body and is merged with it. The difference:

- With the **Rib** the curves form **one chain**. They become **one** wall.
- With the **Web** **every curve** becomes a wall of its own. The curves need not form a chain.

1. In the group menu of **Create**, click **Rib** or **Web**.
2. Click the **curves**, in any order. HalfCube refuses closed curves: “This curve or edge is closed. A wall needs open curves.”
3. In the row **Body to join to**, choose the body the wall is put on.
4. Set the fields (see the table) and click **OK**.

Figure 109<!--abb:dialog-rippe--> shows the **Rib** dialog.

![The “Rib” dialog with curves, thickness and side](bilder/dialog-rippe.png)

| Field | Meaning |
|---|---|
| **Thickness** | The thickness of the wall. Start value 10 mm. |
| **Side** | **Symmetric**: half the thickness on each side of the curve. **One side** or **Other side**: the whole thickness on one side. With **In the sketch plane**, **One side** points where the sketch normal points. With **Along the normal** it lies to the left of the curves, seen in their direction of travel. |
| **Direction** | **In the sketch plane**: the wall lies in the plane of the sketch. **Along the normal**: the wall stands on the curves and grows along the sketch normal up to the body. |
| **Extent** | With the tick **Limit the depth** you set how far the wall grows. Only then does the field **Depth** appear. |

## 9.27 Emboss

**Your goal:** You want to put lettering, a logo or a pattern on a face, raised or engraved.

With **Emboss**, HalfCube puts closed areas of a sketch (also text) onto chosen body faces. The emboss follows the shape of the face, even when it is curved.

1. Draw the area or the text in a sketch.
2. In the group menu of **Create**, click **Emboss**.
3. In the row **Sketch areas**, click the areas of the sketch, then in the row **On faces** the body faces to emboss onto.
4. Choose the **Type**: **Raised** (stands out) or **Engraved** (sunk in).
5. Set the **Depth**. The start value is 10 mm.
6. If needed, choose the **Direction** and click **OK**.

Figure 110<!--abb:dialog-praegen--> shows the **Emboss** dialog.

![The “Emboss” dialog with sketch areas and body faces](bilder/dialog-praegen.png)

The **Direction** is **perpendicular to the sketch** unless you choose otherwise. If you click a line of the sketch, a straight edge or a construction axis, that direction applies. The sketch areas must come from **one** sketch and the body faces must belong to **one** body. Otherwise the dialog says, for example: “This face belongs to another body. An emboss works on faces of one body.”

## 9.28 Thread

**Your goal:** You want to put a standard thread on a pin or into a hole.

A **Thread** lies on a **cylindrical face**. If the face is a pin, an **external thread** results. If it is the wall of a hole, an **internal thread** results. This follows from the face; you do not choose it.

1. In the group menu of **Create**, click **Thread**.
2. Click the cylindrical face. If an earlier step has split it, choose the piece the thread should lie on.
3. Check the **Size**. HalfCube suggests the size that fits the face, otherwise M10. You choose another one from the list, for example M8. Choose another **Pitch** too if you need one.
4. Set the **Extent**. If the tick **Over the whole face** is set (the default), the thread lies on the whole face. Then the rows **Length**, **Offset** and **Start** are missing. If you take the tick out, they appear. **Length** is the length of the thread. With **Offset** the thread starts further from the end of the face (start value 0). **Start** turns the beginning around (see the table).
5. In **Execution** tick **Modelled** if HalfCube should cut the thread turns into the body. Without the tick the thread is **cosmetic**.
6. Click **OK**.

Figure 111<!--abb:dialog-gewinde--> shows the **Thread** dialog.

![The “Thread” dialog with size, execution and extent](bilder/dialog-gewinde.png)

| Field | Meaning |
|---|---|
| **Type** | **External thread** or **Internal thread**. The row is grey and only shows what follows from the face. |
| **Standard** | The row shows **ISO metric**, M1.6 to M36, followed by **coarse**, **fine** or **custom pitch**. |
| **Size** | You choose it from a list. A new size starts with its coarse pitch. A custom pitch stays. |
| **Pitch** | The distance from one thread turn to the next. The list names the coarse pitch first, then the fine pitches of this size, and **Custom pitch** last. |
| **Custom pitch** | The field appears when you choose **Custom pitch** in the list. You type a number or a formula. |
| **Designation** | The name of the thread by the standard: **M12** for the coarse pitch, **M12 × 1.25** for any other pitch. |
| **Major diameter**, **Minor diameter** | They follow from the size and the pitch. |
| **Tolerance class** | 6g for an external thread and 6H for an internal thread. You do not choose it. |
| **Start** | The tick **Start at the other end** reverses the start of the thread. The row appears only if **Over the whole face** is not set. |
| **Execution** | Without the tick the thread is **cosmetic** (default): it does not change the body and is saved with the part. With the tick **Modelled (cut the thread into the body)**, HalfCube cuts the thread turns into the body. |

Figure 112<!--abb:dialog-gewinde-fein--> shows the same size with a fine pitch. The rows **Standard** and **Designation** follow the choice: **ISO metric (fine)** and **M10 × 1.25**.

![The “Thread” dialog with a fine pitch: standard and designation follow the choice](bilder/dialog-gewinde-fein.png)

A **modelled** thread is exact but costs time. It has at most 96 turns. Every rebuild then takes a few seconds longer. The dialog tells you, for example: “A modelled thread with 12 turns makes every rebuild take a few seconds longer.” A modelled thread needs a face that fits the size. If the size does not fit the face, the dialog warns, for example: “M10 does not fit this face (diameter 8 mm). The thread is created all the same.” If the thread reaches past the end of the face, HalfCube shortens it to the face and tells you.

**Limits of the custom pitch:** With a very large pitch the pin would have no core left. The dialog then names the largest possible value; for M12 it is 9.97 mm. With a very small pitch a modelled thread soon has more than 96 turns, and the dialog says that too. A cosmetic thread does not have this lower limit.

Messages: “Enter the size of the thread, for example M10.” – “The offset must not be negative.” – “This pitch is too large for M12: the thread would have no core left. At most 9.97 mm are possible.”

## 9.29 Thicken

**Your goal:** You want to turn a face of a body into a volume, for example a shell on a curved face.

1. In the group menu of **Create**, click **Thicken**.
2. Click the **faces** you want to thicken. They must belong to **one** body.
3. Set the **Thickness**. The start value is 10 mm, at least 0.001 mm.
4. Choose the **Side**: **Outside** (along the face normal, away from the face), **Inside** (against the normal, into the body) or **Both sides** (the **Total thickness**, half on each side).
5. Choose in **Result** what the part becomes and click **OK**.

Figure 113<!--abb:dialog-verdicken--> shows the **Thicken** dialog.

![The “Thicken” dialog with faces, thickness and side](bilder/dialog-verdicken.png)

**Several faces together:** If you choose faces that meet at an angle, for example the top face and one side, HalfCube thickens them together. At the common edge the new layers meet in a mitre. The body stays one piece. HalfCube checks beforehand whether that works. If the thickness is so large that the thickened faces would grow into each other, or one part grows into another, the box “No preview possible” appears with the reason, and no wrong body is made.

**Limits of thickening:**

- HalfCube can join two faces that meet at an angle only if their common edge is a straight line between flat faces or a circle that both faces are turned around (plane, cylinder, cone). It refuses every other edge. The same goes for faces that almost lie on each other (less than about 3° between their directions).
- With free-form faces and torus faces HalfCube cannot check everything beforehand. Look at the result.
- HalfCube refuses some cases with the side **Inside** or **Both sides** with “No preview possible”, although a body could be imagined. Then choose a smaller thickness or the side **Outside**.

## 9.30 Construction geometry: planes, axes, points and coordinate systems

**Your goal:** You need an auxiliary plane, axis, point or a coordinate system of your own, for example a plane at a height of 20 mm for a sketch, or a plane across a path.

**Construction geometry** consists of planes, axes and points. They are **no bodies**. They serve as a **reference**: as a sketch plane, a mirror plane, an axis of revolution, a direction or path, or the plane of a basic body or a coil. A **coordinate system** joins an origin, three axes and three planes into one reference. You find all tools in the tab **Body**, group **Construct**. The button **Offset plane** is directly in the group. All other tools are in the group menu (see Figure 114<!--abb:konstruktion-menue-->). They are ordered like this: the planes first, then the axes, then the points, then the **3D curve**, and last the **Coordinate system**. The menu is long. In a low window you scroll in it until you see the last entries.

![The group “Construct” with the button “Offset plane” and the group menu of the other tools](bilder/konstruktion-menue.png)

The menu is long. If it does not fit on the screen, its upper or lower edge fades out and a small arrow shows that there is more. Scroll with the mouse wheel. The same goes for every other menu that is longer than the room it has.

**The planes:**

| Tool | What you choose | What it does |
|---|---|---|
| **Offset plane** | **Plane**: an origin plane, a construction plane or a flat body face; **Distance** (starts at 10 mm) | A plane at a distance from the chosen plane. A negative distance goes to the other side. |
| **Plane at angle** | **Axis**: a straight edge, a sketch line or a construction axis; **Plane** the axis lies in; **Angle** (starts at 90°) | A plane through the axis, turned by the angle against the chosen plane. |
| **Midplane** | **First plane**, **Second plane** | The plane midway between two planes. If the planes intersect, it halves their angle. |
| **Tangent plane** | **Face**: a body face, curved ones too; **Point** | A plane that touches the face. HalfCube drops the perpendicular from the point onto the face. Where it meets the face, the plane lies flat on it. |
| **Tangent plane at angle** | **Face**: a cylinder or a cone; **Plane**; **Angle** (starts at 90°) | A plane that touches the cylinder or cone along a straight line. The angle turns this line about the axis of the face. At 0° it lies in the direction the chosen plane points to. |
| **Plane normal to curve** | **Curve**: an edge or a sketch curve; **Point** | A plane across the curve at the place nearest to the point. The curve stands square on the plane. |
| **Plane through two lines** | **First line**, **Second line**: each a straight edge, sketch line or construction axis | The plane that contains both lines. The lines cross or are parallel. |
| **Plane through three points** | **First point**, **Second point**, **Third point**: corners, construction points or the origin | The plane through three points. The order decides which way it faces. |
| **Plane along path** | **Path**: edges and sketch curves that are joined; **Position**; if you like **Reverse path** | A plane across the path at the chosen place (see “A path and a position on it”). |

**The axes:**

| Tool | What you choose | What it does |
|---|---|---|
| **Axis through cylinder/cone** | **Face**: a round body face (cylinder, cone or torus) | The axis of rotation of the face. |
| **Axis through edge** | **Edge**: a straight body edge | The line of the edge. |
| **Axis through two points** | **First point**, **Second point** | The line through two points, pointing from the first to the second. |
| **Axis normal to face** | **Face**; **Point** | A line that stands square on the face at the place nearest to the point. It points out of the body. |
| **Axis through two planes** | **First plane**, **Second plane**: planes or flat faces | The line where the two planes cross. The order of the two planes decides which way it points. |

**The points:**

| Tool | What you choose | What it does |
|---|---|---|
| **Point at corner** | **Corner**: the corner of a body | A construction point at the corner. |
| **Point at centre** | **Point or centre**: a corner, a construction point, a sketch point, a circle or circular arc, or a sphere or torus face | A construction point at the chosen point. For a circle, an arc, a sphere or a torus it lies in the middle. |
| **Point through two curves** | **First curve**, **Second curve**: edges or sketch curves; **Crossing** | A construction point where the curves cross (see “Several crossings”). |
| **Point through three planes** | **First plane**, **Second plane**, **Third plane** | A construction point where the three planes meet. |
| **Point at curve and plane** | **Curve**; **Plane**; **Crossing** | A construction point where the curve passes through the plane. |
| **Point along path** | **Path**; **Position**; if you like **Reverse path** | A construction point at the chosen place on the path. |

**The coordinate system** has a tool of its own, **Coordinate system**, in the same menu (see “Creating a coordinate system”).

### How to create a plane, axis or point

All tools except the coordinate system work alike. Here is an offset plane as an example:

1. In the tab **Body**, group **Construct**, click **Offset plane**.
2. Click an origin plane, a construction plane or a flat body face in the view. A click on another plane switches to it.
3. Type the **Distance**. The preview shows the new plane. The dialog first says “Computing the plane …” and then “The plane is computed. Click OK to create it.” (see Figure 115<!--abb:dialog-ebene-versetzt-->)
4. Click **OK**.

![The “Offset plane” dialog with plane and distance](bilder/dialog-ebene-versetzt.png)

For the other tools:

- The dialog has **one field per reference**, for example **First curve** and **Second curve**. As long as nothing is chosen, the field says “No curve chosen” or a similar sentence. A line under the fields says what to click.
- Click the reference **in the view or in the browser**. The active field fills. A click on something else replaces the choice. **Clear** next to the field takes the choice out again.
- With **Plane through three points** and **Axis through two points** there is also the choice **Origin point**. It takes the origin of the model without clicking it.
- Number fields start with a value that mostly fits: lengths at 10 mm, angles at 90°, a share at 0.5. You can also type a formula (see section 5.10).
- When all fields are filled, HalfCube computes the preview. It shows the result in the view. If it does not work, the reason stands under the dialog (see “When HalfCube refuses something”).
- A new construction tool does not start while another one is still open. The space bar starts the tool you used last once more, with the same kind (see section 3.3).

### A path and a position on it

The tools **Plane along path** and **Point along path** need a **path**. That is a chain of edges and sketch curves that hang together without a gap. A single edge or curve is a path too.

1. Choose the tool.
2. Click the edges and sketch curves **one after the other**. Clicking a chosen piece again takes it out.
3. At **Position**, choose how you give the place: as a **Share** or as a **Distance**.
4. Type the number. The **Share** runs from 0 (start) to 1 (end) and starts at 0.5, so in the middle. The **Distance** is the length from the start and starts at 10 mm.
5. If you like, tick **Reverse path**. HalfCube then measures the position from the other end.
6. Click **OK**.

This is how HalfCube reads the position:

- The share refers to the **length** of the whole path, not to the number of pieces. 0.5 is the middle of the length.
- The path runs in the order of its pieces. A single sketch curve runs the way you drew it. A closed curve starts where it has its own start. For a circle that is a fixed point on the circle, which moves with the position of the sketch. A share of 0.25 on a circle therefore depends on the sketch.
- The plane stands across the path. At a corner between two pieces HalfCube takes the direction of the piece you arrive on.
- If the place is not on the path, HalfCube refuses it: “The share lies between 0 and 1.” or “The distance from the start of the path is not negative.” A distance longer than the path gets a message of its own with the length of the path.

### Several crossings: paging through them

If two curves cross more than once, **Point through two curves** has several possible points. The same goes for **Point at curve and plane** when the curve meets the plane several times. You choose the point in the field **Crossing**.

The field shows two arrows and a note like “3 of 10” (see Figure 116<!--abb:dialog-punkt-zwei-kurven-->). The left arrow is called “Previous crossing”, the right one “Next crossing”. Paging runs in a circle: after the last crossing comes the first again.

![The “Point through two curves” dialog with the field “Crossing”](bilder/dialog-punkt-zwei-kurven.png)

- You always start at the first crossing.
- In the view the **chosen** crossing carries a ring with its number. HalfCube does not mark the others.
- The number counts **along the first curve**, in the direction it runs. For a sketch curve that is the direction you drew it in.
- HalfCube knows how many crossings there are only when the preview is done. Until then the field says for example “1 of –”, and the arrows are off.
- If there is only one crossing, the line says “The curves cross only once.” (for curve and plane: “The curve crosses the plane only once.”). The arrows are off then.
- If there is none, it says “There is no crossing. The reason is shown under the window.”
- A number that does not exist is refused by the dialog: “There is no crossing 4, only 3. Choose 1 to 3.”

> [!NOTE]
> Lines and circles count with their **whole** line, even beyond their drawn end. For an ellipse and a spline the whole curve counts, but only as far as it really goes. The first crossing can therefore lie on a piece that you cannot see in the view. If two curves only touch, or miss each other by less than 0.000001 mm, that counts as **one** crossing.

### Creating a coordinate system

A **coordinate system** is a reference of its own with an **origin**, three axes (**X axis**, **Y axis**, **Z axis**) and three planes (**XY plane**, **XZ plane**, **YZ plane**). The axes stand at right angles to each other and follow the right-hand rule. You can turn it any way and put it anywhere in space. You can use all seven parts like the origin of the model: you choose a plane for a sketch, an axis to turn around, or the origin as a point.

1. In the tab **Body**, group **Construct**, click the small arrow under the group name and then **Coordinate system**.
2. At **Defined by**, choose how you fix the system: **Two axes** or **Three points**.
3. Click the references (see below).
4. When the dialog says “The coordinate system is computed. Click OK to apply it.”, click **OK**.

Figure 117<!--abb:dialog-koordinatensystem--> shows the dialog.

![The “Coordinate system” dialog with origin and two axes](bilder/dialog-koordinatensystem.png)

**Two axes:**

| Field | What you click |
|---|---|
| **Origin** | The point where the origin should be: a corner, the centre of a circle, a sketch point, a construction point or the origin of the model. |
| **X axis** | What the X axis should follow as a direction: a straight edge, a round face, a sketch line or an axis. Only the direction counts. The axis need not pass through the origin. |
| **Direction** | The tick **Reverse X** turns the direction of the X axis round. |
| **Second axis** | Choose **Y** or **Z**: which of the two axes you give as the second one. The third follows from it. |
| **Y axis** or **Z axis** | What the second axis should follow as a direction. If it is at a slant to the X axis, HalfCube makes it perpendicular. |
| **Direction** | The tick **Reverse Y** or **Reverse Z** turns the second axis round. |

**Three points:** You click the **Origin**, a **Point on X** (the X axis runs from the origin through this point) and a **Point in XY**. The third point fixes the XY plane and the side the Y axis points to.

The **X axis always stays exactly** as you give it. The second axis is turned so that it stands square on X. The third follows from the two.

**How you see it:**

- In the view HalfCube draws the axes in the colours of the axis navigator: X red, Y green, Z blue. Beyond the end of each axis sits a disc with the letter X, Y or Z. A name tag hangs at the origin, and the origin itself is a small rhombus.
- HalfCube shows the three planes only when you point at the system, when it is chosen, or when a tool asks for a plane. They hide nothing that way.
- In the **browser** the system is in the folder **Construction**. If you unfold its row, you see its seven parts: **XY plane**, **XZ plane**, **YZ plane**, **X axis**, **Y axis**, **Z axis** and **Origin**. The **eye** at the row shows or hides the whole system.
- Wherever a tool asks for a plane, axis or point, you click a part in the view or in the browser. The field then shows the name of the system and of the part, for example “Coordinate system 1, XY plane”.

**Sketches, basic bodies and coils on a plane of the system:** With **Sketch** (see section 4.1), with **Box**, **Cylinder**, **Sphere**, **Torus** (see section 9.21) or with **Coil** (see section 9.22), choose a plane of the system. The axes of the sketch follow those of the origin plane of the same name, carried over into the system. The zero point is the **origin of the system**, not that of the model. The display above the view says for example “on XY plane of Coordinate system 1”. Such a sketch shows no edges of body faces as projected geometry.

A coordinate system is a step in the timeline. You change it later like any step (see section 9.8).

### Creating a 3D curve

A **3D curve** is a fixed curve in space. It does not lie in a plane like a sketch curve. You need it, for example, as the path of a pipe that runs around a body, or as a rail of a loft. A 3D curve is **no body** and has **no constraints of its own**: it comes from what you click and follows it when that changes.

1. In the tab **Body**, group **Construct**, click the small arrow under the group name and then **3D curve**.
2. At **Kind**, choose what the curve comes from: **Intersection**, **Projection**, **Edges** or **Points** (see table).
3. Click the sources in the view. The highlighted field takes the next click. A click on a field makes it the active one.
4. The preview shows the curve. The status line then says “… (preview) · OK creates it · Esc cancels”. Click **OK**.

Figure 118<!--abb:dialog-3d-kurve--> shows the dialog with the kind **Intersection**.

![The dialog “3D curve” with the kind “Intersection” and two chosen faces](bilder/dialog-3d-kurve.png)

| Kind | What you click | What you get |
|---|---|---|
| **Intersection** | **First face** and **Second face**: each a face of a body, an origin plane, a construction plane or a plane of a coordinate system | The curve where the two cut each other. Two planes do not work: they meet in a straight line, which is what **Axis through two planes** is for. |
| **Projection** | **Curve**: one or more curves of a sketch; **Onto face**: one or more faces of a body; **Direction** | The sketch curve laid onto the faces. **Like the sketch** lays it on in the direction the sketch faces. **Normal to the face** lays every point onto the face the shortest way. |
| **Edges** | **Edges**: edges of bodies, sketch curves or other 3D curves, one after the other | One curve from all the pieces. Each piece must meet the next at one end. HalfCube never looks for a way or closes a gap by itself. |
| **Points** | **Points**: corners, sketch points, construction points, circle centres or the origin, one after the other; **Closed** if you like | A smooth curve through all points in this order. **Closed** runs it smoothly from the last point back to the first. This needs at least three points. |

- In a field with several sources another click adds one more. A click on a chosen source takes it out again. **Clear** next to the field empties it.
- If you change the **Kind**, the sources of the other kinds are kept while the dialog is open.
- The name follows the kind: **Intersection curve 1**, **Projection 1**, **Edge curve 1** or **Space curve 1**.
- If no curve comes out, **OK** stays off and the reason is shown under the dialog, for example “The two chosen surfaces do not cut each other, so there is no intersection curve.”

**How you see it:** In the view a 3D curve has the line type **3D curve**, a strong line in a colour of its own. You set its colour and weight under **Settings › Display › Lines**. When you point at the curve or it is selected, it gets wider, a **dot** shows where it starts and an **arrow** its direction (see Figure 119<!--abb:ansicht-3d-kurve-->). In the **browser** it is in its own folder **3D curves** with an eye, in the timeline it is a step of its own.

![A selected 3D curve at the foot of a cylinder on the top of a box; the dot shows where it starts](bilder/ansicht-3d-kurve.png)

**How you use it:** With **Sweep** and **Pipe** you click a 3D curve as the path, with **Loft** as a rail or the centre line. It always counts **as a whole**. A curve of several separate parts is no path. A 3D curve is never part of the profile of a sketch.

**When a source is missing:** If you delete or change something the curve rests on so that it is gone, the dialog shows “Reference lost” and **Choose again** at the field. The curve then also counts among the **broken references** in the status bar (see section 9.9). Steps built on the curve wait until it stands again.

### How you see and find them

- In the view, planes, axes and points appear in a **colour of their own**, magenta by default. A plane is a light fill with a frame and strong corners. An axis is a line with small crosses at the ends. A point is a rhombus. Under the mouse and in the selection they take the colours for highlight and selection. Coordinate systems look different (see above).
- In the **browser** they are in the folder **Construction**. The folder appears as soon as there is construction geometry. Its **eye** shows or hides all of them, and each row has an eye of its own (see section 3.4).
- **If you click a row of the construction in the browser**, HalfCube highlights it in the view. That way you find a plane, axis or point even when you have several.
- Every piece of construction geometry is **one step** in the timeline. You change it later like any step (see section 9.8). A construction step belongs to no body: it never marks the body it refers to as faulty.
- You choose it wherever a function asks for a plane, axis or corner: for example as the sketch plane with **Sketch** (see section 4.1), as the mirror plane with **Mirror** or as the axis with **Revolve**.
- HalfCube keeps the **direction** of an edge or an axis with its name. If the body changes before it, for example by a rounding or a join, the axis does not suddenly turn round.

### When HalfCube refuses something, and warnings

Sometimes the references give no plane, axis or point. Then **OK** stays off, and a box stands under the dialog whose headline fits the tool: “Plane not created”, “Axis not created”, “Point not created” or “Coordinate system not created” (when changing: “… not changed”). The box names the **exact reason** and says what you can choose. The table shows the most common reasons:

| The reason says | What you do |
|---|---|
| The two planes are parallel (distance …), so there is no line where they cross. | Choose two planes that are at an angle to each other. |
| The three points lie on one line … | Choose a point away from that line. |
| The two lines are skew … | Choose two lines that cross or are parallel. Skew means: they do not lie in one plane and never meet. |
| The two lines are parallel (distance …) and never cross. | With **Point through two curves**, choose two lines that are at an angle to each other. |
| The two curves do not meet … Only lines and circles are extended beyond their ends. | Choose other curves. |
| The curve lies in the plane. Every point of it would be a crossing … | Choose a curve that leads out of the plane. |
| The line is parallel to the plane (distance …) and never crosses it. | Choose a line that is at an angle to the plane. |
| Two of the three planes are parallel or lie on top of each other … | Choose three planes that are all at an angle to each other. |
| The three planes all run parallel to one line, like the sides of a prism … | Choose three planes that cross in one point. |
| The point has no single perpendicular onto the face. It lies on the axis of a round face, at the centre of a sphere, at the tip of a cone or beyond the edge of a free-form face. | Choose another point. |
| The point lies at the centre of a circle or an arc … so there is no single perpendicular. | Choose a point away from the centre. |
| The axis of the face stands at a right angle to the reference plane, so there is no direction to count the angle from. | With **Tangent plane at angle**, choose a reference plane that is at a slant to the axis or parallel to it. |
| You chose crossing no. … but there are only … | Choose a number in the range. |
| The two axes are parallel or nearly parallel (… ° between them, at least … ° are needed). | With the **Coordinate system**, choose an axis that differs more. Less than 1° is not enough. |
| The axis does not lie in the reference plane … | With **Plane at angle**, choose an axis that lies in the plane, or another plane. |

HalfCube puts the numbers and lengths in the sentences itself, in the unit of your document.

**A warning instead of a refusal:** With **Plane normal to curve**, the point can lie beyond the end of the curve. There is no perpendicular there. HalfCube builds the plane anyway, at the end point of the curve, square to it. It then does **not** pass through your point. A box under the dialog says so, but it blocks nothing: **OK** stays possible. The headline reads “Plane built with a note:” and says how far the point lies beyond the end, for example “36 mm”. Behind **Show details** is the rest. If you want the plane to pass through the point, choose a point beside the curve (see Figure 120<!--abb:dialog-ebene-warnung-->).

![The box “Plane built with a note” under the dialog “Plane normal to curve”](bilder/dialog-ebene-warnung.png)

The warning stays visible after you created the step: in the timeline a small **warning triangle** sits at the corner of the step, and in the browser a warning triangle stands behind the row. Both have the warning colour, a yellow or brown tone depending on the colour theme, not the red of an error. If you point at it with the mouse, the reason stands there (see section 9.12).

### Limits

This is **not** possible or can surprise you:

- **Tangent plane and axis normal to face:** Cylinders, cones, spheres and tori count with their **whole** surface, even beyond the edge of the body. With every other face, the point must lie so that the perpendicular still meets within the face.
- **Tangent plane at angle** exists only for cylinders and cones. For spheres, tori and other faces, use **Tangent plane** with a point.
- **Plane normal to curve:** If the point lies at the centre of a circle, there is no single perpendicular. The point is refused.
- **Point through two curves:** Only lines and circles are extended beyond their ends. A cut-off ellipse or a spline counts as the whole curve, but not beyond it. Skew lines have no crossing, and HalfCube does **not** take the point of closest approach then. With two closed curves that meet several times, and with closed wavy splines with several entries, the number can change when you change the shape. Then check whether your point is still the one you meant. The same can happen when curve 2 turns from one side of the plane of curve 1 to the other while you change it.
- **Several crossings:** The view marks only the chosen crossing, not all of them.
- **Pieces of a face:** If an earlier step splits a face or edge into pieces, the pieces carry numbers. If another piece appears before them, the numbers can change. A reference to a piece then points to another one or counts as lost. In that case, choose it again (see section 9.9).
- **Path:** The pieces must hang together. A closed curve is a path of its own and cannot be joined with others. Nothing can be added behind a closed curve.
- **Coordinate system:** Two axes less than 1° apart (either way round) are not enough. Neither are two points in one place or three points on a line. The parts of a coordinate system cannot be hidden one by one, only the whole system.
- **Model limit:** Every point of the model may be only as far from the origin as a fixed range in each axis. If a result lies farther out, HalfCube refuses it, and the message names the allowed range.

Messages when choosing: “There is no body yet whose corners could give points for the plane.” – “This edge is not straight. Only a straight edge can be an axis.” – “That is not a corner. Choose the corner of a body.” – “That is no edge and no sketch curve. Choose the parts of the path.” – “That gives no direction. Choose a straight edge, a round face, a sketch line or an axis.”

## 9.31 When a function computes nothing

Every function calculates with the geometry kernel. Sometimes there is no valid body for your values. Then a box appears under the dialog (see section 9.6). This usually helps:

| You see | What you do |
|---|---|
| **No preview possible** | Change the values, the selection or the side. The box shows only the headline and a code. You see the reason under **Show details** (see section 21.1). |
| **Reference lost** | Choose the reference again with **Choose again** (see section 9.15). |
| A step is red | An earlier step has changed the body this step needs. See section 9.12. If the engine crashed on the step, see section 9.50. |
| **The engine did not compute the preview** | You do not have to do anything. The engine restarts and the preview comes back by itself (see section 21.2). |
| **OK** is off | A line in the dialog says what is missing: a face, an axis, a target body or a valid value. |

## 9.32 Changing bodies: the group “Modify” at a glance

**Your goal:** You already have a body and want to change it: round edges, hollow it out, move faces, join or split bodies, move a body or take it out of the part.

These tools are in the tab **Body**, in the group **Modify**. Four tools have a button of their own: **Press/Pull**, **Fillet**, **Chamfer** and **Shell**. All others are in the **group menu**. That is the small arrow under the name of the group (see section 3.3). The group ends with four entries for material and appearance. They are at the bottom of the menu and are no timeline steps (see chapter 14).

Figure 121<!--abb:aendern-menue--> shows the four buttons of the group and the upper part of the opened group menu. The menu is longer than the window and continues downward: scroll in the menu with the mouse wheel. Its end, with the entries for material and appearance, is shown in Figure 223<!--abb:material-menue--> in chapter 14.

![The upper part of the group menu “Modify”](bilder/aendern-menue.png)

| Tool | What it does | Section |
|---|---|---|
| **Press/Pull** | Moves a face along its normal. The neighbouring faces follow. | 9.33 |
| **Fillet** | Rounds edges with a radius. | 9.34 |
| **Chamfer** | Bevels edges. | 9.35 |
| **Shell** | Hollows out a body, open at chosen faces if you like. | 9.36 |
| **Draft** | Tilts faces against a pull direction. | 9.37 |
| **Scale** | Makes bodies larger or smaller. | 9.38 |
| **Combine** | Joins bodies, cuts them from each other or keeps what they have in common. | 9.39 |
| **Offset face** | Moves faces of a body by a distance. | 9.40 |
| **Replace face** | Extends or cuts back flat faces up to a target. | 9.41 |
| **Split body** | Splits a body into several bodies. | 9.42 |
| **Split face** | Splits faces of a body into several faces. The body stays one body. | 9.43 |
| **Split silhouette** | Splits faces along their outline. | 9.44 |
| **Move/Copy** | Moves, turns or copies bodies. With Ctrl + C and Ctrl + V you copy bodies without this tool as well. | 9.45 |
| **Align** | Moves bodies so that a face, an axis or a point lies on another one. | 9.46 |
| **Remove** | Takes bodies out of the result from a point of the timeline on. | 9.47 |
| **Delete** | Deletes chosen bodies together with the steps that made them. | 9.48 |
| **Recompute all** | Rebuilds the whole part from scratch. | 9.49 |
| **Change parameters** | Opens the window for the parameters (see chapter 7). | 7 |
| **Physical material** | Sets what bodies are made of and shows their mass. | 14.2 |
| **Appearance** | Sets colour, pattern and shine. | 14.4 |
| **Materials** | Manages the appearances and materials of the document. | 14.5 |
| **Bill of materials** | Lists all bodies with material, volume and mass. | 14.7 |

If a step makes the computation crash, section 9.50 helps.

### How the tools start

- Click the button or choose the entry in the group menu. The tools have no key of their own.
- If you chose something in the view before, the dialog takes it at once. With **Fillet** and **Chamfer** these are edges. With **Shell**, **Draft**, **Offset face**, **Replace face**, **Split face** and **Split silhouette** they are faces. With **Scale**, **Combine**, **Split body**, **Move/Copy**, **Align** and **Remove** they are bodies. You can also click a face of the body. Then its body counts.
- If a tool has nothing it can change, its button is grey. The hint on the button names the reason, for example “There is no body yet whose edges could be rounded.”
- All tools are grey while the engine is not ready (“The engine is not ready right now.”). They are grey as well while another function is open (“Confirm or cancel the open function first.”).
- The **Space bar** starts the last tool again (see section 3.3). This holds for all tools of the group except **Delete**, **Recompute all** and **Change parameters**.

### How the dialogs work

The dialogs are built as in section 9.15. This holds for everything in this group except **Delete**, **Recompute all** and **Change parameters**:

1. A hint above the view says what to click, for example “Choose the edges you want to round”. The key **Esc** is shown with it; it cancels the dialog.
2. You click in the view what is asked for. HalfCube highlights what a click would take. A click on something chosen takes it out again. You click further edges and faces on the preview. What only comes from the step itself cannot be chosen; the status bar says so then. The button **Clear** on a row clears its selection.
3. Lengths start at **10 mm**. The start value is selected, the first number replaces it. Angles and factors start with values of their own. They are named with the tools.
4. The preview shows the result at once and follows every entry.
5. Click **OK** or press **Enter**. The result is **one step** in the timeline and **one step** for undo.

**Largest value and slider:** In **Fillet** (in the sketch too), **Chamfer**, **Shell**, **Draft**, **Offset face** and the **Taper** of an extrusion, two rows stand under the value field:

- A **slider** from 0 to the largest value the geometry allows. Dragging changes the value, the preview follows. With the slider focused, the arrow keys (one digit), **Page Up** and **Page Down** (ten digits), **Home** and **End** work too. The slider never goes beyond the maximum.
- A line such as “**max. 17.07 mm** · Edge 3 limits”. A click on **max. 17.07 mm** puts this value into the field. It is **rounded down** to the digits shown, never up. New documents show lengths with three decimal places, for example “max. 9.999 mm”. The part after the dot says which of the chosen edges or faces sets the limit. Point at it and the view marks the place with a ring and a label.

HalfCube looks for the largest value after the first preview. Until then the line says “Computing the maximum …” and the slider is dashed and waits. It searches once per choice. Typing or dragging the same number starts no new search, only other edges or faces do, or another number of the same step. The search runs in the background and lets every preview go first. Turning and zooming stay smooth. If it finds no result within 2 seconds, the line says “max. not determined · time limit reached”. The geometry kernel then checks the value only when it computes. If nothing limits the value up to the size of the model, the line says for example “No maximum up to 72.80 mm”. The slider then ends at a round number.

If you type more than is possible, the dialog says so at once, for example “Too large: 18 mm, at most 17.07 mm possible.” **OK** is then off, and the view marks the place that sets the limit. **Offset face** has both limits: “min. −6.20 mm · max. 31.40 mm”. Too far inward says “Too small: …, at least … possible.” The dialogs are a little taller with these rows. Their size does not change when the result comes.

**Several numbers in one dialog:** Where a step has more than one number, each has its own line: the second distance and the angle of a **Chamfer**, the radius at the ends and the radius of every support point in **Fillet** with **Points**, the second angle of **Draft**, and the taper of each side in an extrusion with **Two sides** (with “Side 1:” and “Side 2:” in front). Only the first number has a slider. The maximum of one number holds for the other numbers as they stand. If another changes, HalfCube computes it again: the second distance that fits a first of 8 mm is another than the one that fits 2 mm. If a number is too large, the message names it (“Distance 2: Too large: …”). With a face as input an extrusion has no taper, so no line either.

**“Largest value found”:** HalfCube looks for the largest value at which the result still builds, and found no gap below it in the models it checked. Single values can still fail at a special case, for example when a fillet arc touches a neighbouring edge exactly. The preview then names the reason, and a slightly different value builds. The tooltip of **max.** says so too. HalfCube never sets the value by itself, only on your click.

**Cancelling:** **Cancel**, the red button at the top right of the dialog and the key **Esc** discard everything. Nothing changes in the document. In these dialogs the **right-click** in the view takes nothing back. The one exception is the handle in the view that you are dragging (see section 9.45).

**Undo:** A confirmed step is gone again with **Ctrl + Z**. **Ctrl + Y** brings it back.

**Changing later:** A double-click on the step in the timeline opens the dialog again with the old values (see section 9.8). If a chosen face, edge or body no longer exists later, the step turns red. The field then says **Reference lost** and offers **Choose again** (see section 9.9).

**If an earlier step ended the body:** An earlier step may have taken a body out of the result: **Remove** removed it, or **Combine** used it up as a tool body. Then the body is no longer there at this point of the timeline. The field in the dialog says, for example, “The body “Body2” was removed by Remove1 and is no longer there at this point of the timeline. Choose again or change the earlier step.” For **Combine** it reads “… was used up by Combine1 …”. The timeline offers **Choose again** at that step. Choose another body or change the earlier step.

**Messages:** If the values do not work, a box with the headline **No preview possible** stands under the dialog. **Show details** shows the reason (see section 9.6). When you confirm, the headline can read **… not applied**, for example **Fillet not applied**. The document then stays unchanged. **The engine did not compute the preview** needs no attention: the engine restarts and the preview comes back by itself (see section 21.2). The messages of the single tools are in their sections.

## 9.33 Press/Pull

**Your goal:** You want to pull a face of a body out a little or press it in. The neighbouring faces grow or shrink with it.

The tool recognises what you click and then does the fitting thing:

| You choose | What happens |
|---|---|
| A face of a body | The dialog **Press/Pull** opens. |
| A closed area of a finished sketch | **Extrude** starts with this area (see section 9.1). |
| A fillet that a **Fillet** step made | That step opens, so that you change the radius (see section 9.34). |

This is how you go on:

1. In the tab **Body**, in the group **Modify**, click **Press/Pull**. Above the view it says “Choose a face or a sketch area”. If you chose a face before, the dialog opens at once.
2. Click the face. You add further faces of **the same** body with further clicks.
3. Type the **Distance**. It starts at 10 mm. A positive distance moves the faces out of the body, a negative one into it. A distance of 0 moves nothing. The dialog then says “A distance of 0 moves nothing. Enter a distance that is not 0.”
4. Alternatively, with a flat face you drag the **arrow** in the view. The distance in the field follows the arrow.
5. Click **OK**.

Figure 122<!--abb:dialog-druecken-ziehen--> shows the dialog **Press/Pull**. The number 1 marks the drag arrow at the face.

![The dialog “Press/Pull” with a face and a distance](bilder/dialog-druecken-ziehen.png)

The step is called **Press/Pull1**, **Press/Pull2** and so on in the timeline. A double-click on it opens the same dialog again. The **Space bar** starts **Press/Pull** again (see section 3.3). The dialog is the same as the one of **Offset face** (see section 9.40), but carries the title **Press/Pull**. **Offset face** works the same, but has no drag arrow and does not recognise sketch areas and fillets.

**Messages** you can see:

| Message | What it means and what you do |
|---|---|
| There is no body and no sketch area yet that could be pressed or pulled. | The tool has nothing to move. First make a body or a sketch with a closed area. |
| This face belongs to another body. Press/Pull works on the faces of one body. | The chosen faces come from two bodies. Choose faces of one body. |
| This face belongs to the preview and has no name yet. Wait until the preview is done. | Wait a moment and click the face again. |
| This face is a fillet made by “Fillet1”. The step is open: change its radius there. | You clicked a fillet. The step **Fillet** is open. Change the radius there. |
| This face fills a corner made by “Fillet1”. The step is open: its shape follows the radii of the edges that meet there. | The corner face has no value of its own. Change the radii of the edges that meet there. |
| This face is a fillet made by “Fillet1”. Open the step in the timeline to change its radius. | The step could not open by itself. Double-click it in the timeline. |
| Extrude cannot be started right now. Choose the sketch area and start Extrude yourself. | Start **Extrude** with the key **E** or the button. |
| At this distance a face would reach another part of the body or pass through it. At most … is possible. | Choose a smaller distance. |
| A chosen face runs smoothly into a neighbouring face that does not move with it, such as a fillet. Choose that face too or change the fillet itself. | Add the neighbouring face or change the fillet in the step **Fillet**. |
| The faces cannot be moved by …. Choose another distance. | Change the distance. |

**Cancelling:** A second click on the button **Press/Pull** while the tool is waiting for your click ends it. **Esc** also cancels the dialog. The right-click does nothing. **Ctrl + Z** takes the confirmed step back (see section 9.32).

## 9.34 Fillet

<!--clip:fillet-->

**Your goal:** You want to round sharp edges of a body, evenly or with a changing radius.

**Fillet** works with **sets of edges**. A set is a group of edges that get the same radius or the same course of the radius. If you want 2 mm at one edge and 5 mm at another, you make two sets.

This is how you round:

1. In the tab **Body**, in the group **Modify**, click **Fillet**.
2. Click an **edge**. HalfCube chooses it with **all edges that join it smoothly**. The fillet always runs along the whole chain. A click on a chosen edge or on its fillet takes it out again.
3. Under **Course**, choose how the radius changes along the chain (see the table).
4. Type the **Radius**. It starts at 10 mm.
5. If you want another radius at other edges, click **Add another set**. The new set is called **Set 2**. You choose its edges as above. **Remove set** takes a set away again.
6. Click **OK**.

Figure 123<!--abb:dialog-abrunden--> shows the dialog **Fillet** with one set, a chosen edge and the radius.

![The dialog “Fillet” with an edge and a radius](bilder/dialog-abrunden.png)

| Field | Meaning |
|---|---|
| **Edges** | The chosen edges of the set. Without an edge it says “No edge chosen”. |
| **Course** | **Same** (default): the same radius along the whole chain. **Linear**: the radius changes evenly from the start of the chain to its end. **Points**: the radius is given at support points and passes smoothly from one to the next. |
| **Radius** | The radius of the fillet, at least 0.001 mm, default 10 mm. With **Points** the field is called **Radius at the ends**. It applies at the start and the end of the chain as long as no support point lies there. |
| **Radius** with **Linear** | Two fields under the captions **Start** and **End**, both start at 10 mm. |
| Slider and **max.** | Under the radius stand the slider and the largest radius of the set (see section 9.32, “Largest value and slider”). Every set has its own maximum. With **Linear** only the line with the maximum stands under the two fields. It holds for the larger of the two ends. With **Points** the radius at the ends and every support point have a line of their own without a slider. |
| **Swap start and end** | The button with the turn arrow next to **Course**. It turns the course around. It is off with **Same**, because an equal radius has no start. The preview shows where the chain starts. |
| **Support points** | Only with **Points**. You choose 1 to 5. A new point comes after the last one and first has the radius at the ends. The first point lies at 50 %. |
| **Point 1**, **Point 2** … | The column **Position** says where the point lies on the chain: 0 % is its start, 100 % its end. Each point lies after the one before. The column **Radius** gives the radius at this point, at least 0.001 mm. |

You may write the radius and the positions as a formula with parameters (see section 5.10). If a chain forms a closed ring, the radius at its start and at its end has to be the same.

**Messages** you can see:

| Message | What it means and what you do |
|---|---|
| There is no body yet whose edges could be rounded. | The button is grey, because there is no body. |
| This edge belongs to another body. A fillet works on the edges of one body. | Choose edges of one body. |
| This is not an edge that a fillet can round. | Click an edge of the body. |
| This edge only comes from the fillet. Choose an edge of the body before it. | You clicked an edge of the fillet in the preview. Choose an edge of the body before the step. |
| This is a corner face where several fillets meet. Click an edge or a fillet. | A corner face cannot be chosen. Click an edge. |
| The edges are still being prepared. Please wait a moment. | Wait a moment. |
| Choose the edges you want to round first. / Set 2 has no edges. Choose its edges or remove the set. | **OK** is off while a set has no edge. |
| Radius must be at least 0.001 mm. / … must lie between 0 % and 100 %. / … must lie after the point before it. | Change the value in the field that is named. |
| Set 1 cannot be rounded with this radius. … | Choose a smaller radius in this set. |
| Chosen edge 2 in set 1 cannot be rounded with this radius … | There is too little room next to this edge. Take it out, or give it a set of its own with a smaller radius. |
| Each edge of set 1 can be rounded on its own with this radius, but not all of them together … | Two fillets of the set overlap. Choose a smaller radius, or take one of the edges out. |
| The fillet of set 1 would leave a gap in one place … | Choose a smaller radius, or take out the edge it names. |
| Each set can be rounded on its own, but not all of them together … | The fillets of two sets overlap. Choose smaller radii. |
| Set 1 and set 2 reach the same chain of edges that join each other smoothly. … | A chain belongs to **one** set. Take its edge out of one of the two sets. |
| The edges of set 1 form a closed chain. On a closed chain the radius at its start and at its end is the same … | Make the two radii equal or choose **Same**. |
| Set 1 has an edge where two faces join smoothly. There is nothing to round there … | Take the edge out of the set. |
| A chosen edge no longer exists on the body at this point of the timeline. Choose the edges again. | An earlier step changed the edge. Click **Choose again** (see section 9.9). |

**Cancelling and undo:** **Esc** and **Cancel** discard the dialog. The right-click does nothing. You take back a confirmed fillet with **Ctrl + Z**. The step is called **Fillet1**, **Fillet2** and so on.

## 9.35 Chamfer

<!--clip:chamfer-->

**Your goal:** You want to bevel edges of a body.

Like **Fillet**, **Chamfer** works with **sets of edges** (see section 9.34). A set has a kind and its distances. The chamfer always runs along the whole chain of smoothly joining edges. The dialog says how many edges that is: “The chamfer runs along the whole chain: 4 edges.”

1. In the tab **Body**, in the group **Modify**, click **Chamfer**.
2. Click the **edges**. A click on a chosen edge takes it out again.
3. Choose the **Kind**: **Equal distance**, **Two distances** or **Distance and angle**.
4. Type the values.
5. If you want other values at other edges, click **Add another set**.
6. Click **OK**.

Figure 124<!--abb:dialog-fase--> shows the dialog **Chamfer** with the kind **Two distances**.

![The dialog “Chamfer” with two distances](bilder/dialog-fase.png)

| Kind | Fields | Meaning |
|---|---|---|
| **Equal distance** (default) | **Distance** (10 mm) | The chamfer cuts the same distance from the edge on both faces. |
| **Two distances** | **Distance 1** and **Distance 2** (10 mm each) | **Distance 1** measures on the first face of the edge, **Distance 2** on the other. |
| **Distance and angle** | **Distance** (10 mm) and **Angle** (45°) | The distance measures on the first face of the edge. The chamfer face stands at this angle to it. The angle is above 0° and below 90°. |

Which face is the first, HalfCube decides by the name of the face. It stays the same when you change the model before it. With the tick **Swap sides** the first distance measures on the other face. All distances are at least 0.001 mm.

Under the first **Distance** stand the slider and the largest distance of the set (see section 9.32, “Largest value and slider”). The second distance and the angle have a line of their own with the maximum, but no slider. The angle ends below 90°.

**Messages** you can see:

| Message | What it means and what you do |
|---|---|
| There is no body yet whose edges can be chamfered. | The button is grey, because there is no body. |
| This edge belongs to another body. A chamfer works on the edges of one body. | Choose edges of one body. |
| This is not an edge that a chamfer can be applied to. | Click an edge of the body. |
| This edge only comes from the chamfer. Choose an edge of the body before it. | Choose an edge of the body before the step. |
| The edges are still being prepared. Please wait a moment. | Wait a moment. |
| Choose the edges you want to chamfer first. / Set 2 has no edges. … | **OK** is off while a set has no edge. |
| Distance must be greater than 0. / … must be at least 0.001 mm. / Angle must be greater than 0° and less than 90°. | Change the value in the field that is named. |
| The edges cannot be chamfered with the distance …, for example because it is too large for a face next to them or because the chamfers of neighbouring edges run into each other. Choose a smaller distance. | Make the distance smaller. The dialog names the set concerned: “Set 2 is affected.” |
| Set 1 and set 2 reach the same chain of smoothly continuing edges. … | Put the edges of the chain into **one** set. |
| A chosen edge no longer exists on the body at this point of the timeline. Choose the edges again. | Click **Choose again** (see section 9.9). |

**Cancelling and undo:** **Esc** and **Cancel** discard the dialog. The right-click does nothing. You take back a confirmed chamfer with **Ctrl + Z**. The step is called **Chamfer1**, **Chamfer2** and so on.

## 9.36 Shell

<!--clip:shell-->

**Your goal:** You want to hollow out a body, for example a can or a housing, open at one or more faces.

1. In the tab **Body**, in the group **Modify**, click **Shell**.
2. Click the faces where the shell is to be **open**. The wall is removed there. A click on an inner wall opens that one too. A click on an open face closes it again. Alternatively, choose the body itself in the row **Body** at the top.
3. Type the **Wall thickness**. It starts at 10 mm.
4. Choose the **Side**.
5. Click **OK**.

Figure 125<!--abb:dialog-schale--> shows the dialog **Shell** with one open face and the wall thickness.

![The dialog “Shell” with an open face and a wall thickness](bilder/dialog-schale.png)

| Field | Meaning |
|---|---|
| **Body** | The body that is hollowed out. It follows from the first chosen face. |
| **Open faces** | The faces where the shell stays open. Without an open face it says “None: closed hollow body”. The body then becomes a closed hollow body with a cavity inside. |
| **Wall thickness** | The thickness of the wall, at least 0.001 mm, default 10 mm. With **Both** the field is called **Total wall thickness**. |
| **Side** | **Inside** (default): the wall grows into the body. Its outer side stays where it is. **Outside**: the wall grows out of the body. The cavity is the former body. **Both**: the wall goes half inwards and half outwards. |

Under the **Wall thickness** stand the slider and the largest wall thickness (see section 9.32, “Largest value and slider”).

**Messages** you can see:

| Message | What it means and what you do |
|---|---|
| There is no body yet that could be hollowed out. | The button is grey, because there is no body. |
| This face belongs to another body. Close the open faces first or choose the body above. | Close the open faces first (a click on an open face closes it, or **Clear**) or choose the body above. |
| This face only comes from the shell. Choose a face of the body. | You clicked the inner face of the preview. Choose a face of the body. |
| This face only comes from a later step. Choose a face that exists before the shell. | Choose a face that already exists before the step. |
| Wall thickness must be greater than 0. / … must be at least 0.001 mm. | Change the value. |
| The body cannot be hollowed out with this wall thickness and these open faces: walls would meet each other or another part of the body, an opening cannot be cut that way, or the body is hollow already or made of several parts. | Choose a thinner wall or other open faces. |
| A face curves with a radius of …, more tightly than the wall on its side is thick … | Choose a thinner wall or another side. |
| The hollowed body would fall apart into several parts because an opening runs all the way around. | Choose other open faces. |

**Cancelling and undo:** **Esc** and **Cancel** discard the dialog. The right-click does nothing. You take back a confirmed shell with **Ctrl + Z**. The step is called **Shell1**, **Shell2** and so on.

## 9.37 Draft

**Your goal:** You want to tilt faces of a body slightly, so that a cast or moulded part comes out of its mould.

You need three things: the **faces** that are tilted, the **neutral plane** and the **pull direction**. The faces turn about the line where they meet the neutral plane. The neutral plane stays in its place. The pull direction is the direction in which the tool is pulled away from the part.

1. In the group menu **Modify**, choose **Draft**.
2. Click the **Faces**. They can be flat, cylindrical and conical faces. A click on a chosen face takes it out again. Faces that join a chosen one smoothly (a fillet, for example) are tilted along even if you do not choose them.
3. Click the **Neutral plane**: a flat face, an origin plane or a construction plane.
4. If needed, choose the **Pull direction**. Without a choice the normal of the neutral plane applies (the field then says “Normal of the neutral plane”). A plane (its normal), an axis, a straight edge or a sketch line can be the pull direction. **Clear** sets the normal of the neutral plane again.
5. Type the **Angle**. It starts at 3°.
6. Click **OK**.

Figure 126<!--abb:dialog-formschraege--> shows the dialog **Draft**.

![The dialog “Draft” with faces, neutral plane and angle](bilder/dialog-formschraege.png)

| Field | Meaning |
|---|---|
| **Faces** | The faces that are tilted. |
| **Neutral plane** | The plane that stays in its place. |
| **Pull direction** | The direction in which the part is pulled out of the mould. Default: the normal of the neutral plane. |
| **Reverse pull direction** | Turns the pull direction around. What became narrower along the pull direction becomes wider, and the other way round. |
| **Angle** | The angle between the tilted face and the pull direction, greater than −90° and less than 90°, not 0. Positive makes the body narrower along the pull direction, negative wider. Default 3°. |
| **Both sides** | The neutral plane splits the faces: above it (along the pull direction) the **Angle** applies, below it the **Angle of other side**. It is measured against the reversed pull direction and also starts at 3°. 0 leaves that side as it is. |

Under the **Angle** stand the slider and the largest angle for the chosen faces (see section 9.32, “Largest value and slider”). With a negative angle the lower limit is added. The second angle of two sides has a line of its own with the maximum, but no slider.

**Messages** you can see:

| Message | What it means and what you do |
|---|---|
| There is no body yet whose faces can be tilted. | The button is grey, because there is no body. |
| This face belongs to another body. A draft works on the faces of one body. | Choose faces of one body. |
| This face has no name yet because it belongs to the preview. Wait until the preview is done. | Wait a moment and click again. |
| That is not a plane. A planar face, an origin plane or a construction plane can be the neutral plane. | Choose a fitting plane. |
| That is not a direction. A plane (its normal), an axis, a straight edge or a sketch line can be the pull direction. | Choose a fitting direction or **Clear**. |
| These faces cannot be tilted … | Take free-form faces and spheres out of the selection. |
| Angle must not be 0: a draft of 0 degrees tilts nothing. / … must be greater than −90° and less than 90°. | Change the angle. |
| The draft is not possible with these values: a tilted face would no longer meet its neighbours, the neutral plane is parallel to a chosen face, or the pull direction does not fit it. | Choose a smaller angle, another neutral plane or another pull direction. |
| These faces cannot be tilted because of their shape, for example a free-form surface or a sphere. That includes faces that join a chosen face smoothly and would be tilted along with it. | Choose other faces. |
| Choose the faces you want to tilt first. / Choose the neutral plane first. | **OK** is off while something is missing. |

**Cancelling and undo:** **Esc** and **Cancel** discard the dialog. The right-click does nothing. You take back a confirmed draft with **Ctrl + Z**. The step is called **Draft1**, **Draft2** and so on.

## 9.38 Scale

**Your goal:** You want to make one or more bodies larger or smaller, evenly or in one direction.

1. In the group menu **Modify**, choose **Scale**.
2. Click the **Bodies**. A click on a face chooses its body. A click on a chosen body takes it out again. All chosen bodies are scaled about the same point and keep their names.
3. If needed, click the **Reference point**. It stays in its place when you scale. Everything else grows or shrinks away from it. Without a choice the origin applies.
4. Under **Scaling**, choose **Uniform** or **Per axis**.
5. Type the **Factor**. It starts at 2.
6. Click **OK**.

Figure 127<!--abb:dialog-skalieren--> shows the dialog **Scale** with the scaling **Uniform**.

![The dialog “Scale” with a reference point and a factor](bilder/dialog-skalieren.png)

| Field | Meaning |
|---|---|
| **Bodies** | The bodies that are scaled. They have to be bodies that a step before this one makes. |
| **Reference point** | A corner, a construction point, the origin or a sketch point. Without a choice the origin. |
| **Scaling** | **Uniform**: one factor for all three axes, the shape stays the same. Flat and round faces stay what they are. **Per axis**: one factor per axis, the body is stretched or squeezed in one direction. Flat faces stay flat. Round faces become free-form faces. |
| **Factor** | Above 1 enlarges, below 1 shrinks. 2 doubles all lengths, 0.5 halves them. The volume grows with the factor to the power of three. Default 2. The factor is greater than 0. |
| **Factor X**, **Factor Y**, **Factor Z** | Only with **Per axis**. The factor along the X axis (to the right), the Y axis (to the back) and the Z axis (up). 1 keeps the length in that direction. All three start at 2. |

A factor is no length. That is why it does not start at 10 mm. A formula with parameters is possible, too.

**Messages** you can see:

| Message | What it means and what you do |
|---|---|
| There is no body to scale yet. | The button is grey, because there is no body. |
| This body is only made after this step. Only bodies made by an earlier step can be scaled. | You are editing an earlier step. Choose a body that exists there. |
| An earlier step that a chosen body stands on did not work. Fix that step first, or choose the bodies again. | Repair the earlier step (see section 9.12). |
| That is not a point. A corner, a construction point, the origin or a sketch point can be the reference point. | Choose a fitting point. |
| Factor must be greater than 0. / … must be at least …. | Change the value. |
| Choose the bodies to scale first. | **OK** is off while no body is chosen. |
| The chosen reference point is no longer there at this place of the timeline. | Choose it again with **Choose again**. Without a choice the origin applies. |

**Cancelling and undo:** **Esc** and **Cancel** discard the dialog. The right-click does nothing. You take back a confirmed scaling with **Ctrl + Z**. The step is called **Scale1**, **Scale2** and so on.

## 9.39 Combine

**Your goal:** You have several bodies and want to join them into one, cut one from another or keep only what lies in both.

The **target body** is the body that is changed. It keeps its name. The **tool bodies** act on it. You need at least two bodies that an earlier step has not used up.

1. In the group menu **Modify**, choose **Combine**.
2. Click the **target body**. A click on the chosen body takes it out again.
3. Click the **tool bodies**. With further clicks you add further tool bodies. They act one after the other, in the order in which you chose them.
4. Choose the operation: **Join**, **Cut** or **Intersect**.
5. Under **Afterwards**, decide whether the tool bodies stay.
6. Click **OK**.

Figure 128<!--abb:dialog-kombinieren--> shows the dialog **Combine** with a target body and two tool bodies.

![The dialog “Combine” with a target body and tool bodies](bilder/dialog-kombinieren.png)

| Field | Meaning |
|---|---|
| **Target body** | The body that is changed. |
| **Tool bodies** | The bodies that act on the target body. |
| **Join** (default) | The tool bodies are joined to the target body. |
| **Cut** | The tool bodies are cut from the target body. |
| **Intersect** | Of the target body only what also lies in all tool bodies is left. |
| **Afterwards**: **Keep tool bodies** | The tick is off at the start. Then the tool bodies are absorbed in this step and are gone afterwards. With the tick they stay as bodies of their own. |

**The row “used up by” in the browser:** A tool body that the step used up does not vanish from the browser. Its row is paler and carries the addition **used up by Combine1**. There is no **Transparency** menu for this row any more. If you take back the step **Combine1** with **Ctrl + Z** or suppress it (see section 9.11), the body is there again.

**Messages** you can see:

| Message | What it means and what you do |
|---|---|
| Combining needs at least two bodies that an earlier step has not used up. | The button is grey. Make a second body. |
| This body does not exist at this point of the timeline: it is made later, or an earlier step used it up. | Choose another body. |
| That is the target body. A body cannot be its own tool. | Choose another body as the tool. |
| Choose the target body. / Choose at least one tool body. | **OK** is off while something is missing. |
| The body “Body2” is still used by Extrude2, but this step would use it up. Switch on “Keep tool bodies” or choose another body. | A later step uses the body. Switch on **Keep tool bodies**. This also holds when you edit **Combine** at the rollback marker in front of later steps: **OK** stays off until you keep the body. |
| The target body “Body1” was already used up by Combine1 and is not there any more. Choose it again. | Choose a body that still exists. |
| The target body “Body1” is made by a step that fails (Extrude1). Fix that step or choose another body. | Repair the step that is named (see section 9.12). |
| A tool body, or a piece of it, does not touch the body it is to be joined to (…). A separate part would result in the body. | Move the tool body or change the order of the tools. |
| A tool body lies entirely inside the body (…). The join adds nothing. | Choose another body or another operation. |
| No tool body reaches into the target body (…). The cut would remove nothing. | Move the tool bodies or choose another target body. |
| A tool body and the body (…) have no volume in common. Nothing would be left. | Change the tool body or choose another one. |

**If the step turns red later:** The hint text of the step then holds a similar text that speaks of the “new part”: “The new part, or a piece of it, does not touch the body it should be joined to. A separate part would result in the body.” and “The new part lies entirely inside the body it should be joined to. Joining adds nothing.” In both cases the tool body is meant. The remedy is the same as in the table.

**Cancelling and undo:** **Esc** and **Cancel** discard the dialog. The right-click does nothing. You take back a confirmed combine with **Ctrl + Z**. The step is called **Combine1**, **Combine2** and so on.

## 9.40 Offset face

**Your goal:** You want to move one or more faces of a body by a fixed distance, for example to make a wall thicker.

1. In the group menu **Modify**, choose **Offset face**.
2. Click the **Faces**. You add further faces of the same body with further clicks. A click on a chosen face takes it out again. All chosen faces move by the same distance.
3. Type the **Distance**. It starts at 10 mm.
4. Click **OK**.

Figure 129<!--abb:dialog-flaeche-versetzen--> shows the dialog **Offset face**.

![The dialog “Offset face” with a face and a distance](bilder/dialog-flaeche-versetzen.png)

A positive distance moves the faces out of the body, a negative one into it. The neighbouring faces grow or shrink with them. A distance of 0 moves nothing: “A distance of 0 moves nothing. Enter a distance that is not 0.”

**Press/Pull** (section 9.33) does the same and has the drag arrow in the view in addition.

Under the **Distance** stand the slider and both limits: how far the faces go inward and outward (see section 9.32, “Largest value and slider”). The slider runs from the lower to the upper limit.

**Messages** you can see:

| Message | What it means and what you do |
|---|---|
| There is no body yet whose faces could be moved. | The button is grey, because there is no body. |
| This face belongs to another body. Only faces of one body can be offset together. | Choose faces of one body. |
| This face has no name yet because it belongs to the preview. Wait until the preview is done. | Wait a moment and click again. |
| Choose the faces you want to move first. | **OK** is off while no face is chosen. |
| The faces cannot be moved by …. Choose another distance. | Change the distance. |
| At this distance a face would reach another part of the body or pass through it. At most … is possible. | Choose a distance that is not greater than the one named. |
| A chosen face runs smoothly into a neighbouring face that does not move with it, such as a fillet. … | Choose that face too or change the fillet itself. |
| A chosen face no longer exists on the body at this point of the timeline. Choose the faces again. | Click **Choose again** (see section 9.9). |

**Cancelling and undo:** **Esc** and **Cancel** discard the dialog. The right-click does nothing. You take back a confirmed offset with **Ctrl + Z**. The step is called **Offset face1**, **Offset face2** and so on.

## 9.41 Replace face

**Your goal:** You want to extend flat faces of a body up to another face or cut them back to it.

The **target face** is the face up to which the body reaches. Along the normals of the chosen faces the body grows up to it or is cut back to it. The neighbouring faces continue straight.

1. In the group menu **Modify**, choose **Replace face**.
2. Click the **flat** faces you want to replace. You add further faces of the same body with further clicks.
3. Click the **Target face**: a face of a body (a curved one, too), an origin plane or a construction plane.
4. Click **OK**.

Figure 130<!--abb:dialog-flaeche-ersetzen--> shows the dialog **Replace face**.

![The dialog “Replace face” with a face and a target face](bilder/dialog-flaeche-ersetzen.png)

**Messages** you can see:

| Message | What it means and what you do |
|---|---|
| There is no body yet whose faces could be replaced. | The button is grey, because there is no body. |
| This face belongs to another body. Only faces of one body can be replaced together. | Choose faces of one body. |
| A target face can be a face of a body, an origin plane or a construction plane. | Choose a fitting target face. |
| Choose the faces you want to replace first. / Choose the target face first. | **OK** is off while something is missing. |
| Only planar faces can be replaced. Choose planar faces. | Take curved faces out of the selection. |
| The target face does not lie everywhere in front of or behind the chosen faces, seen along their normals, or it runs along that direction. The body would stay open there. Choose a target face that covers the faces completely. | The target face has to cover the chosen faces. |
| The target face no longer exists at this point of the timeline. Choose the target face again. | Click **Choose again** (see section 9.9). |

**Cancelling and undo:** **Esc** and **Cancel** discard the dialog. The right-click does nothing. You take back a confirmed replacement with **Ctrl + Z**. The step is called **Replace face1**, **Replace face2** and so on.

## 9.42 Split body

**Your goal:** You want to split a body into several bodies with a plane, a face or another body.

The first piece keeps the name of the body. Each further piece becomes a body of its own in the browser.

1. In the group menu **Modify**, choose **Split body**.
2. Click the **Body** that is split. A click on a face chooses its body.
3. Under **Tool is**, choose **Plane or face** or **Body**.
4. Click the **Tools**. With **Plane or face**, a click on a face takes that face as the tool, a click on an origin or construction plane takes the whole plane. With **Body**, a click on a face takes the whole body it belongs to. The split then runs along its surface. With further clicks you add further tools. A click on a chosen tool takes it out again.
5. If a tool face does not reach all the way through the body, switch on **Extend faces**.
6. Click **OK**.

Figure 131<!--abb:dialog-koerper-teilen--> shows the dialog **Split body** with the number of resulting bodies.

![The dialog “Split body” with a body and a plane](bilder/dialog-koerper-teilen.png)

| Field | Meaning |
|---|---|
| **Body** | The body that is split. |
| **Tool is** | **Plane or face** (default) or **Body**. |
| **Tools** | The tools. Pieces that lie on the same side of every tool stay one body. |
| **Extend faces** | The tick is off at the start. A tool face that does not reach all the way through the body is then extended along its own shape. Planes are always unlimited. |

A line in the dialog says how many bodies result, for example “Gives 3 bodies. Pieces on the same side of every tool stay one body.” As long as not everything is chosen it says “Choose the body and at least one tool that crosses it completely.”

**Messages** you can see:

| Message | What it means and what you do |
|---|---|
| There is no body to split yet. | The button is grey, because there is no body. |
| Choose a face or a body; the whole body is split. | Click a body or one of its faces. |
| A tool can be an origin plane, a construction plane or a face. | Choose a fitting tool. |
| This face cannot be a tool: the step makes it itself. | Choose a face that already exists before the step. |
| This face already shows the preview of the split. Clear the tools, then choose it as the first tool. | Click **Clear** at the tools and choose again. |
| This is the body that is split. Only another body can be a tool body. | Choose another body. |
| The tool cuts nothing (…). Choose a tool that crosses the body or the faces. | Move the tool or switch on **Extend faces**. |
| The split now gives a different number of bodies than before. Open the step for editing and confirm it with OK. | An earlier step changed the split. Open the step and confirm it. |
| The body “Body2” is still used by …, but this split no longer makes it. … | Choose the tools so that there are as many pieces again. |
| These tools give no split. Choose other tools or another body. | Change the tools. |

**Cancelling and undo:** **Esc** and **Cancel** discard the dialog. The right-click does nothing. You take back a confirmed split with **Ctrl + Z**. The step is called **Split body1**, **Split body2** and so on.

## 9.43 Split face

**Your goal:** You want to split one or more faces of a body into several faces, for example to get a line on the face. The body stays **one** body.

1. In the group menu **Modify**, choose **Split face**.
2. Click the **Faces** that are split. All faces belong to one body. A click on a chosen face takes it out again.
3. Under **Tool is**, choose **Plane or face** or **Sketch curves**.
4. With **Plane or face**, click an origin plane, a construction plane or a face as the **Tool**. It cuts the chosen faces where it meets them. A tool face is not extended.
5. With **Sketch curves**, click the curves of a finished sketch: lines, arcs, circles or splines. All curves come from **one** sketch. Under **Projection**, choose how they are laid onto the faces: **Normal** (on the shortest way) or **Along direction** (like a shadow). With **Along direction** you click the **Direction**: an axis, a straight edge or a sketch line.
6. Click **OK**.

Figure 132<!--abb:dialog-flaeche-teilen--> shows the dialog **Split face** with the tool **Sketch curves**.

![The dialog “Split face” with sketch curves](bilder/dialog-flaeche-teilen.png)

| Field | Meaning |
|---|---|
| **Faces** | The faces that are split. |
| **Tool is** | **Plane or face** (default) or **Sketch curves**. |
| **Tool** | The plane or face that cuts. |
| **Curves** | The curves of the sketch. They split the faces along their trace. |
| **Projection** | **Normal** (default) or **Along direction**. |
| **Direction** | Only with **Along direction**: the direction in which the curves are thrown onto the faces. |

The tool has to cross every face completely. A line in the dialog says so as long as something is missing: “Choose the faces and the tool that splits them.”

**Messages** you can see:

| Message | What it means and what you do |
|---|---|
| There is no body yet whose faces could be split. | The button is grey, because there is no body. |
| This face belongs to another body. Split face works on the faces of one body. | Choose faces of one body. |
| This face cannot be named right now. Wait until the preview is done and click it again. | Wait a moment and click again. |
| A tool can be an origin plane, a construction plane or a face. | Choose a fitting tool. |
| This face is being split; it cannot be the tool as well. | Choose another face as the tool. |
| Choose curves of a finished sketch: lines, arcs, circles or splines. | Click curves of a sketch. |
| This curve belongs to another sketch. … | Click **Clear** to take another sketch. |
| A direction can be an origin axis, a construction axis, a straight edge or a sketch line. | Choose a fitting direction. |
| The tool cuts nothing (…). Choose a tool that crosses the body or the faces. | Move the tool. |
| This tool gives no split. Choose another tool or other faces. | Change the tool. |

**Cancelling and undo:** **Esc** and **Cancel** discard the dialog. The right-click does nothing. You take back a confirmed split with **Ctrl + Z**. The step is called **Split face1**, **Split face2** and so on.

## 9.44 Split silhouette

**Your goal:** You want to split faces along their outline, as you see them from one direction.

The split runs exactly where the face, seen from the chosen direction, tilts across the line of sight. The body stays **one** body.

1. In the group menu **Modify**, choose **Split silhouette**.
2. Under **Split**, choose **Chosen faces** or **Whole body**.
3. With **Chosen faces**, click the **Faces**. All belong to one body. With **Whole body**, click the **Body**. Then every face on which an outline line lies from this direction is split.
4. Click the **View direction**: a plane (its normal), a flat face, an axis, a round face (its axis), a straight edge or a sketch line.
5. Click **OK**.

Figure 133<!--abb:dialog-silhouette-teilen--> shows the dialog **Split silhouette**.

![The dialog “Split silhouette” with a face and a view direction](bilder/dialog-silhouette-teilen.png)

| Field | Meaning |
|---|---|
| **Split** | **Chosen faces** (default): only the chosen faces are split. **Whole body**: every face of the body with an outline line is split. |
| **Faces** or **Body** | Depending on the choice under **Split**. |
| **View direction** | The direction from which the outline is seen. |

**Messages** you can see:

| Message | What it means and what you do |
|---|---|
| There is no body yet whose faces could be split. | The button is grey, because there is no body. |
| This face belongs to another body. Split silhouette works on the faces of one body. | Choose faces of one body. |
| Choose a face or a body; the faces of the whole body are split. | Click a body or one of its faces. |
| A direction can be a plane, a flat face, an axis, a round face (its axis), a straight edge or a sketch line. | Choose a fitting direction. |
| Seen from this direction the chosen faces have no silhouette line (…). Choose another direction or other faces. | Change the direction or choose other faces. |
| Choose the faces or the body and the view direction. | **OK** is off while something is missing. |
| This direction gives no split. Choose another direction or other faces. | Change the direction. |

**Cancelling and undo:** **Esc** and **Cancel** discard the dialog. The right-click does nothing. You take back a confirmed split with **Ctrl + Z**. The step is called **Split silhouette1**, **Split silhouette2** and so on.

## 9.45 Move and copy

**Your goal:** You want to move, turn or copy one or more bodies, with numbers or with handles in the view.

1. In the group menu **Modify**, choose **Move/Copy**.
2. Click the **Bodies**. A click on a face chooses its body. A click on a chosen body takes it out again.
3. Choose the **Kind**: **Move**, **Rotate**, **Point to point** or **Free**.
4. Enter the values (see the table) or drag the handles in the view (see below).
5. If needed, switch on **Copy instead of move**.
6. Click **OK**.

Figure 134<!--abb:dialog-verschieben--> shows the dialog **Move/Copy** with the kind **Move**.

![The dialog “Move/Copy” with X, Y and Z](bilder/dialog-verschieben.png)

| Kind | Fields | Meaning |
|---|---|---|
| **Move** (default) | **X**, **Y**, **Z** | The bodies are moved by a distance in X, Y and Z. X starts at 10 mm, Y and Z at 0. A negative value moves the other way (X to the left, Y to the front, Z down). |
| **Rotate** | **Axis**, **Angle** | The bodies are turned about an axis. An origin axis, a construction axis, a straight edge, a sketch line or a round face (cylinder, cone) can be the axis. The angle starts at 90°. A positive angle turns counter-clockwise when you look against the axis direction. A negative one turns the other way. |
| **Point to point** | **From**, **To** | The bodies are moved so that the point **From** lands on the point **To**. A corner, a construction point, a sketch point or the origin can be a point. |
| **Free** | **Motion** | A motion that you made with the handles in the view: move and turn together. The field says “Made with the handles in the view”. Choose another kind to replace it with numbers. |
| all kinds | **Copy instead of move** | The tick is off at the start. Then the bodies themselves are moved. With the tick the bodies stay where they are, and a copy of each is made that is moved. |

### The handles in the view

With the kind **Move** and with **Free**, the view shows handles at the chosen bodies. They sit at the centre of the box that encloses the chosen bodies. This point is called the **pivot**. The handles always have the same size on the screen.

Figure 135<!--abb:verschieben-griffe--> shows the axis arrows on the left (1 to 3 for X, Y, Z) and the rotation rings on the right (4 to 6), which appear after the pivot is touched.

![The handles at the pivot: arrows and rings](bilder/verschieben-griffe.png)

- **Three arrows** point along the axes: X in red, Y in green, Z in blue. If you drag an arrow, the bodies move in that direction. If you point at an arrow, it says “X axis · drag to move”.
- **Rings** appear only when you touch the pivot. It says “Pivot · the rings for turning appear here”. There is one ring per axis, in the colour of the axis it turns about. If you drag a ring, the bodies turn about this axis. If you point at a ring, it says “Turn about X”. While turning, the view shows the angle, for example “90°”.
- When you drag an arrow, the view shows a pale box where the bodies stood at the start, and a dimension line with the value. You can type the value there as well. It is the same field as in the dialog.
- The fields in the dialog follow the handles. If you drag an arrow, the kind becomes **Move** and the fields show the lengths. If you turn a ring, the kind becomes **Free**. This also holds if you dragged an arrow and a ring. The fields of the kind **Rotate** (**Axis** and **Angle**) you fill only with numbers.
- An arrow changes only its own axis. The two other fields keep their values.
- The handles do not snap anywhere.
- A click on a handle without dragging changes nothing.
- With **Esc** or the **right-click** you cancel a drag that you are making. All fields jump back to the state before the drag, a formula that stood in a field included. The dialog stays open.

**Messages** you can see:

| Message | What it means and what you do |
|---|---|
| Moving needs at least one body. | The button is grey, because there is no body. |
| A body is needed here: click a body or one of its faces. | You clicked something else. |
| That is not an axis. Choose an origin or construction axis, a straight edge, a sketch line or a round face. | Choose a fitting axis. |
| That is not a point. Choose a corner, a construction point, a sketch point or the origin. | Choose a fitting point. |
| That cannot be chosen here, the view no longer knows it. Choose it again. | Click it again. |
| With 0 in all three directions nothing moves. Enter a distance in at least one direction. | Type a distance. |
| Choose the bodies that are moved. / Choose the axis to turn about. / Choose the point that is moved. / Choose the point it is moved to. | **OK** is off while something is missing. |
| A chosen body is made by a step that fails (…). Fix that step or choose other bodies. | Repair the step that is named (see section 9.12). |
| The copy “Body3” is still used by …, but this step no longer makes it. Turn “Copy” on again or choose the same bodies. | A later step uses the copy. Switch **Copy instead of move** on again. |
| With these values the motion no longer fits the model. Check the bodies and the references. | Choose bodies and references again. |
| The chosen axis is no longer there at this point of the timeline. Choose it again. | Click **Choose again** (see section 9.9). |

**Cancelling and undo:** **Esc** and **Cancel** discard the dialog. A right-click on a handle that you are dragging only cancels the drag. Otherwise it does nothing. You take back a confirmed motion with **Ctrl + Z**. The step is called **Move1**, **Move2** and so on.

### Copying and pasting with Ctrl + C and Ctrl + V

**Your goal:** You want one more of a body or of some sketch elements, exactly where you point, without opening a dialog.

This is how you copy and paste:

1. Choose one or more whole bodies in the view. In an open sketch you choose sketch elements instead, for example points and lines.
2. Press **Ctrl + C**. The status bar says, for example, ““Body1” copied · Ctrl+V pastes at the pointer”.
3. Move the pointer over the view to the place where the copy should sit.
4. Press **Ctrl + V**. The copy appears at once. The status bar says “Pasted · Ctrl+Z: undo”.

Figure 136<!--abb:einfuegen-ziel--> shows a pasted body on the face of another body. The number 1 marks the lightly tinted target face, the number 2 the anchor cross.

![Pasting onto a face: target face and anchor cross](bilder/einfuegen-ziel.png)

**Where the copy sits:**

- If you point at a body, the copy sits on the face you point at. It is only moved, not turned.
- If you point into free space, the copy sits on a plane parallel to the ground, at the height of the original.
- The target face is tinted for a moment. A small cross shows the anchor point the copy hangs on.
- In a sketch the copy sits where the pointer is in the sketch.

**What holds afterwards:**

- The copy is chosen.
- Every **Ctrl + V** makes one copy. You can paste as often as you like.
- Every paste is **one** step for undo. With bodies the timeline shows a step **Move1** with **Copy instead of move** switched on (see section 9.45). In a sketch the paste makes a copy of the elements (see section 6.9).
- Sketch elements can only be pasted into the open sketch they came from. Dimensions and constraints cannot be copied on their own. They go along with the elements. Projected edges are not copied along.
- The clipboard works only inside HalfCube. Other programs do not see it. If you open or create another document, it is empty.
- There is no setting for this.

**When the keys do not copy:** The **focus** is the element that currently receives the keyboard. **Ctrl + C** and **Ctrl + V** copy and paste only when the focus is on the page or in the 3D view. In a field, a menu and a dialog they keep their usual effect on text. With Shift or Alt added they are other shortcuts. If you hold the key down, it pastes only once.

**Messages** you can see. They appear briefly over the view. Nothing is copied or pasted:

| Message | What it means and what you do |
|---|---|
| Nothing chosen to copy. Choose bodies in the view, or sketch elements in an open sketch. | Choose what you want to copy first. |
| Nothing to paste. Copy bodies or sketch elements with Ctrl+C first. | The clipboard is empty. Press **Ctrl + C** first. |
| Sketch elements can only be pasted into an open sketch. Nothing was pasted. | Open the sketch the elements came from. |
| Only sketch elements can be pasted into a sketch. Finish the sketch to paste bodies. | Finish the sketch, then paste. |
| The sketch elements come from “Sketch1”. They can only be pasted into that sketch. | Open the sketch that is named. |
| The copied original “Body1” is not in the model any more (deleted, used up or undone). Nothing was pasted. | Copy again what exists now. |
| The copied sketch elements are not in the sketch any more. Nothing was pasted. | Copy the elements again. |
| The copy would lie exactly on its original. Point somewhere else. | Point somewhere else. |
| The target is too far from the model. Point closer to the model. | Point closer to the model. |
| Move the pointer over the view, then press Ctrl+V. | The pointer is not over the view. |
| The pointer does not point at any place in space (the view looks parallel to the ground). Tilt the view or point at a body. | Tilt the view a little or point at a body. |
| Projected edges cannot be copied. Choose elements of the sketch itself. | Take the projected edges out of the selection. |
| Dimensions and constraints cannot be copied on their own; they go along with the elements. Choose points, lines or other sketch elements. | Choose the elements themselves. |
| What you chose is not there any more. Nothing was copied. | Choose again. |
| This choice cannot be copied. | Choose something else. |
| A change is still running. Try again in a moment. | Wait a moment. |

Projected edges that were chosen when you copied are simply left out. The status bar then says “Projected edges were not copied along.”

## 9.46 Align

**Your goal:** You want to move bodies so that a face, an axis or a point lies exactly on another one, for example to put two parts together face to face.

The bodies turn and move only as far as needed.

1. In the group menu **Modify**, choose **Align**.
2. Click the **Bodies** that are moved. A click on a face chooses its body.
3. Under **From**, click what is aligned: a flat face or plane, an axis or straight edge, or a point. The kind decides what you can choose under **To**.
4. Under **To**, click where it is aligned to. It has to be of the **same kind** as under **From**.
5. If needed, switch **Direction** (see the table) and switch on **Copy instead of move**.
6. Click **OK**.

Figure 137<!--abb:dialog-ausrichten--> shows the dialog **Align**. The number 1 belongs to the face **From**, the number 2 to the face **To**.

![The dialog “Align” with From and To](bilder/dialog-ausrichten.png)

| Field | Meaning |
|---|---|
| **Bodies** | The bodies that are moved. |
| **From** | A flat face, plane, straight edge, axis, sketch line or a point (corner, construction point, sketch point or origin). |
| **To** | The same kind as under **From**: a face or plane for a face, an axis or edge for an axis, a point for a point. |
| **Direction** | With faces: the tick **Same way instead of facing**. When it is off, the two faces lie on each other (their normals point against each other); when it is on, they point the same way. With axes: the tick **Reverse the direction**. It turns the bodies so that the axis points the other way. With points the field does not exist. |
| **Copy instead of move** | The tick is off at the start. Then the bodies themselves are moved. With the tick the bodies stay where they are, and a copy of each is made that is aligned. |

With a point, the first point is moved onto the second. The bodies do not turn.

**Messages** you can see:

| Message | What it means and what you do |
|---|---|
| Aligning needs at least one body. | The button is grey, because there is no body. |
| A body is needed here: click a body or one of its faces. | You clicked something else. |
| That cannot be chosen here. Choose a flat face, an origin or construction plane, a straight edge, an axis, a sketch line or a point. | Choose something fitting. |
| That does not fit “From”: “To” has to be of the same kind (face, axis or point). | Choose the same kind under **To**. |
| Choose the bodies that are aligned. / Choose what is aligned. / Choose where it is aligned to. | **OK** is off while something is missing. |
| “From” and “To” do not match, or they do not give a plane, an axis or a point at this point of the timeline. Choose two references of the same kind. | Choose both references again. |
| The chosen reference “From” is no longer there at this point of the timeline. Choose it again. | Click **Choose again** (see section 9.9). The same holds for “To”. |
| With these values the alignment no longer fits the model. Check the bodies and the references. | Choose bodies and references again. |

**Cancelling and undo:** **Esc** and **Cancel** discard the dialog. The right-click does nothing. You take back a confirmed alignment with **Ctrl + Z**. The step is called **Align1**, **Align2** and so on.

## 9.47 Remove

**Your goal:** You want to take a body out of the result without deleting the steps that made it, for example an auxiliary body that you only need for computing.

**Remove** is a step of the timeline. From this point on, the body is no longer in the result. The steps that made it stay in the timeline. With **Ctrl + Z**, or if you suppress the step **Remove** (see section 9.11), the body is back.

1. In the group menu **Modify**, choose **Remove**. The dialog is called **Remove**.
2. Click the **Bodies** that are removed. A click on a chosen body takes it out again.
3. Click **OK**.

Figure 138<!--abb:dialog-entfernen--> shows the dialog **Remove** and, in the browser, the row of the removed body.

![The dialog “Remove” with a chosen body](bilder/dialog-entfernen.png)

The row in the dialog is called **Bodies**. If there is no body that the step can remove, it says “There is no body here that this step can remove.” In the browser the row of the removed body stays. It is paler and carries the addition **removed by Remove1**.

After you confirm, the status bar says, for example, “"Body2" removed”.

**Messages** you can see:

| Message | What it means and what you do |
|---|---|
| There is no body to remove yet. | The button is grey, because there is no body. |
| Choose the bodies you want to remove first. | **OK** is off while no body is chosen. |
| The body “Body2” is not there at this point of the timeline: a later step makes it, or an earlier one already took it out of the result. | Choose a body that exists at this point. |
| The body “Body2” is still used by Extrude3 after this. Remove it only when no later step needs it any more. | A later step uses the body. Do not remove it or change the later step. |
| An earlier step already took this body out of the result (…): it was removed, or used up as a tool body by Combine. There is nothing left for this step to work on. | Choose another body or take back the earlier step. |
| Remove not possible: The document is unchanged. Open Remove in the toolbar: it says why it does not work. | Open the tool **Remove**. The dialog names the reason. |

**Cancelling and undo:** **Esc** and **Cancel** discard the dialog. The right-click does nothing. You take back a confirmed removal with **Ctrl + Z**. The step is called **Remove1**, **Remove2** and so on.

## 9.48 Delete

**Your goal:** You want to take one or more bodies out of the document for good, with the steps that made them.

**Delete** works with the bodies you chose in the view as **whole bodies**. It opens no dialog but asks first.

1. Choose one or more whole bodies in the view (see chapter 12).
2. In the tab **Body**, in the group **Modify**, click **Delete** in the group menu.
3. A question says what will happen. For one body it reads “Delete the body “Body2”?”, for several “Delete 3 bodies?”. It has the same lists as when you delete a step (see section 9.11): the steps that build on it and are deleted with it, the bodies that vanish, and the bodies that stay and lose what the deleted steps did to them.
4. Click **Delete**. **Cancel** has the focus. So Enter and Esc cancel.

Figure 139<!--abb:loeschen-rueckfrage-koerper--> shows the question.

![The question when deleting a body](bilder/loeschen-rueckfrage-koerper.png)

The body is deleted with the step that made it. Everything happens in **one** step for undo: “Undo” (Ctrl + Z) brings everything back in one go. After deleting, the status bar says, for example, “Deleted: Body2”.

**If a step made several bodies:** A step such as **Split body** makes several bodies. The same holds for one piece of a split and for the copy of a **Move/Copy** step. If you choose only one of these bodies, **Delete** would take the others with it. HalfCube then asks: “The step “Split body1” makes several bodies”. The question names all bodies of this step and the chosen one. The button there is called **Remove**. It takes only the chosen body out of the result from this point on (see section 9.47). The steps stay in the timeline. With **Ctrl + Z** the body is back.

**Messages** you can see:

| Message | What it means and what you do |
|---|---|
| Choose a whole body you want to delete first. | You did not choose a whole body, for example only a face. Choose a body. |
| Delete not possible: The body and its steps stay in the document. Check whether a formula still needs the step, and try again. | A formula uses a value from the steps. First change or remove that formula (see section 9.11). |
| Remove not possible: The document is unchanged. … | See section 9.47. |

The button is grey while there is no body (“There is no body to remove yet.”), the engine is not ready or another function is open.

**Cancelling and undo:** In the question, **Cancel** or **Esc** cancels. You take back the deletion itself with **Ctrl + Z**. The Space bar does not start **Delete** again.

## 9.49 Recompute all

**Your goal:** You want the whole part computed from scratch, for example because a computation got stuck after an error or because you do not trust the result.

HalfCube remembers computed steps and only recomputes what changes. **Recompute all** leaves this memory out and rebuilds **every** step of the timeline. It changes nothing in the document.

1. End open functions. While a dialog is open, the button is grey (“Confirm or cancel the open function first.”).
2. In the tab **Body**, in the group **Modify**, click **Recompute all** in the group menu.
3. The status bar says “Recomputing all steps ...”. The hint above the view counts the seconds when it takes longer (see section 21.2).
4. Afterwards the status bar says how many steps were recomputed:

| Result | Message in the status bar |
|---|---|
| Everything worked | “All 12 steps recomputed (0.8 s)” |
| There is only one step | “The step was recomputed (0.1 s)” |
| Some steps fail | “12 steps recomputed, 2 of them with an error (0.9 s)” |

The steps with an error are marked as usual (see section 9.12).

**Recompute all** also helps with a step that made the engine crash (see section 9.50): the button clears the list of crashed steps, and HalfCube computes these steps again.

**Messages** you can see:

| Message | What it means and what you do |
|---|---|
| There is no step to recompute yet. | The button is grey, because the timeline is empty. |
| The engine is not ready right now. | Wait until the engine runs again (see section 21.2). |
| Recompute not possible: The engine did not answer. The document is unchanged. Try again when the engine is ready. | Wait and try again. |

The Space bar does not start **Recompute all** again. Recomputing makes no step in the timeline and nothing that you take back with **Ctrl + Z**.

## 9.50 When a step makes the computation crash

Very rarely, a step makes the geometry kernel crash so that the engine stops. This can be due to the values you entered or to a fault in the kernel. Without protection the engine would crash again at every rebuild and the document would be blocked. So HalfCube helps you like this:

1. **The engine restarts.** The window **Restarting the engine** names the step: “The engine crashed while computing the step “Fillet1”.” If the crash happened while displaying a body, it says “The engine crashed while displaying the body “Body2”, which the step “Fillet1” made.” Below it says what happens now: “It restarts by itself. The step “Fillet1” is then not computed again and shows as failed; everything else is built as usual. Change its values or suppress it; changed values are computed again.” If the step was only just being made, it says “The engine crashed while computing the new step.” instead; the step is then not added and your document stays as it was. You do not have to do anything.

Figure 140<!--abb:engine-neustart-absturz--> shows the window after a new step crashed.

![The window “Restarting the engine” after a crash](bilder/engine-neustart-absturz.png)

2. **The document stays open.** HalfCube sends your document to the engine again, without this step. Everything else is built as usual. The step stands in the timeline and in the browser as **failed** (see section 9.12). The reason reads: “This step was not computed: the engine crashed on it at the last attempt. Change its values or suppress it; changed values are computed again. “Recompute all” in the “Modify” group tries it again with the old values.” The code of the message is `HC-STEP-STEP_CRASHED`. Steps that build on it report “This step builds on a step that failed.”
3. **This restart does not count** towards the three restarts in one minute from section 21.2 if the engine could name the step.

**What you can do:**

| You want to | How |
|---|---|
| Repair the step | Double-click it and change its values, for example a smaller radius (see section 9.8). A different name alone does not count as a change. With changed values HalfCube computes the step again. |
| Switch the step off for now | Suppress it (see section 9.11). |
| Remove the step | Delete it (see section 9.11). |
| Try it again unchanged | Choose **Recompute all** (see section 9.49). If the step crashes again, HalfCube remembers it again. |

**How long HalfCube remembers the step:** Only while the program runs. The file holds nothing of it. If you open a document or restart HalfCube, HalfCube starts without this list, and the step is computed again. If you change, suppress or delete the step, HalfCube forgets it as well.

If the crash happens with values that look quite normal to you, report it (see section 21.6).

## 9.51 Mesh bodies from STL and OBJ files

STL and OBJ files describe a shape not with faces and edges but with many small **triangles**. A 3D scan or a model from another program is often built this way. You bring them into your document with **File › Import…** (see section 14.9); HalfCube turns them into a **mesh body**.

Importing a mesh file is a step of the timeline called **Insert mesh**. You can change, suppress and delete it later like any other step (see section 9.11).

### Importing a file

1. Choose **File › Import…**, or drag the file onto the HalfCube window.
2. In the file window, choose a file with the extension `.stl` or `.obj`. Large files need a few seconds afterwards.
3. In the window **Import**, check the details (see below and section 14.9).
4. Confirm with **Import**. With **Cancel** or Esc the document stays unchanged.

Importing works only in the installed program. Figure 141<!--abb:netz-dialog--> shows the window with an STL file.

![The window “Import” with an STL file: file, target, unit and size, content and the list “Found while reading”](bilder/netz-dialog.png)

**The details for a mesh file:**

| Field | What it shows or does |
|---|---|
| **File** | The name of the file. It is **saved inside the project**; you do not need the original afterwards. With **Other file…** you choose another file. |
| **Unit** | What one unit of the file means. STL and OBJ files contain only numbers without a unit. HalfCube **suggests** millimetres and says “Assumed: Millimetres”. If the mesh is longer than 1 in no direction, it suggests metres. You can choose millimetres, centimetres, metres or inches. |
| **Size** | The extent of the mesh in X, Y and Z in millimetres, calculated with the chosen unit. If the result is unusual (longer than a metre, or shorter than 2 mm in every direction), a note says so. |
| **Content** | One mesh body named like the file, with the tag **Mesh body**, and whether the mesh is closed. A closed mesh encloses a space and has a volume. An open mesh has gaps or borders; its volume cannot be determined. |

The mesh cannot be rotated when it is imported. You set its position afterwards in the step (see below).

The step is named after the file; the body gets the same name. In the browser the body carries the tag **Mesh body**. Figure 142<!--abb:netz-koerper--> shows two mesh bodies in the view and in the browser.

![Two mesh bodies in the view; in the browser each carries the tag “Mesh body”](bilder/netz-koerper.png)

### Changing an inserted step

Double-click the step in the timeline or in the browser. The dialog is then called **Edit a mesh**. You can change the unit, the file and the **Offset X**, **Offset Y** and **Offset Z**. The offset moves the mesh from the coordinates in the file; 0 leaves it where the file puts it. A formula with parameters is possible too (see section 5.10). The mesh appears as a preview in the view meanwhile. If the file is missing, it says “File missing”, and you choose it again. The unit and the position are kept.

### What a mesh body looks like and what it can do

- It shows its triangles as **fine lines**. For meshes above 1.5 million triangles the lines are left out. Above 60,000 triangles it has no outline.
- You can **look at** it and **click** it in the view.
- You can **measure** it (see section 13.5), show it in a **section** (see section 13.6) and colour it with the **mesh face groups** (see section 13.14). The **centre of mass** (see section 13.8) counts it if it is closed.
- There is no **distance** between a mesh body and another thing. **Find overlap** does not check it. If you pick a mesh for an analysis that needs exact faces, HalfCube says so.
- **Functions that need faces, edges or corners** cannot be applied to it, for example fillet, combine or projecting into a sketch. HalfCube says so as soon as you pick it for such a function: ““Body1” is a mesh body. It is made of triangles and has no faces, edges or corners this function could work with.” When projecting: “A mesh body cannot be projected: it is made of triangles and has no exact edges and faces.”

### What happens when you save

An inserted mesh file is **saved inside the project** (see section 20.9). The project file becomes larger as a result. All meshes of a document together may have at most 240 MiB and 10 million triangles. If a mesh file is missing when you save, HalfCube writes nothing and says so (see section 20.8). After a document with large meshes, automatic backups are made less often (see section 20.7).

### When a file is not taken

HalfCube checks the file before it takes it over. The window **Import** and the dialog **Edit a mesh** name the reason and, if known, the line or the triangle (“Place: line 12.” or “Place: triangle 7.”). The step keeps the file it had.

| Message | What it means | What you can do |
|---|---|---|
| … changed while it was read, or is damaged. | The checksum did not match while reading. | Try it again. |
| … is incomplete or damaged: its length does not match what it says itself, or its end is missing. | The file is cut off. | Export it again. |
| … is no readable STL or OBJ file: one place holds something this format does not have. | The extension does not match the content, or the file is broken. | Check the extension. Export the file again. |
| … contains a coordinate that is no finite number. | The file has an invalid number. | Export the mesh again. |
| … contains a face with a point the file does not have. | A triangle refers to a point that is missing. | Export the mesh again. |
| … contains no triangle with an area, so there is nothing to show. | All triangles are empty. | Choose another file. |
| … has too many triangles. 5 million are allowed. | Too many triangles in one file. | Simplify the mesh in the program it comes from. |
| … is too large. 256 MiB are allowed. | The file is too large. | Simplify the mesh or export it as binary STL. |
| … does not fit into this project any more: all mesh files together would have …, … are allowed. | All meshes of the document together would be too large. | Remove another mesh or simplify this one. |
| … could not be read because the engine did not answer. | The engine was not reachable. | Try it again once it is running. |
| All meshes of the model together would have … triangles; … are allowed. | The sum of all meshes in the document is too large (10 million triangles). | Remove or suppress another mesh, or simplify this one. |
| The mesh file of this step is no longer there. | The file in the project is missing. | Open the step and choose the file again; the unit and the position are kept. |

If the extension does not fit the content (a `.step` file that is an STL), HalfCube reads what the file is and says so in the window (see section 14.9). Only when you change the file in **Edit a mesh** is a mesh file required: another extension shows `HC-FILE-008` (see section 20.8).

## 9.52 Components: a device made of several parts

A **component** is one part in your document. It has its own sketches, bodies and construction geometry, and it can contain further components. That way you divide a device into **Housing**, **Lid** and **Bracket**, for example. A single part needs no extra component.

The whole document is the top component. As soon as there are others, it is the **assembly**.

**Making a component:**

1. In the tab **Body**, click **New component** at the far left (group **Assembly**). You also find it in the menu of a component (right-click in the browser) and in the search.
2. Type a name in the small window. Under **Belongs to**, choose the component it should lie in. The active one is preselected.
3. Click **Create** or press Enter. The new component is **active** at once: what you draw now goes into it.

Figure 143<!--abb:komponenten-neu--> shows the small window.

![The window “New component” with name and “Belongs to”](bilder/komponenten-neu.png)

**Turning bodies into a component:** Right-click a body and choose **As a new component…**. If several bodies are selected, it takes all of them. A group in the timeline can be turned into one too: right-click the group, **Turn into a component**.

**The active component:** You always work in exactly one component.

- **Activating:** In the browser, click the **circle** of the component, double-click its row or choose **Activate** in the menu. By keyboard: Enter selects the row, a second Enter activates it. In the view, a double-click on a pale body activates its component.
- **In the browser** a coloured **band** lies behind the active component and everything in it, and its circle is filled.
- **In the view** all other components are **pale**. A click on a pale body only chooses it as a reference, for example for measuring.
- **At the top left of the view** stands the path to the active component. **To the assembly** makes the top component active again; then nothing is pale any more.
- Activating changes nothing in the model and is no step for Ctrl + Z. After a file is opened, the top component is active.

Figure 144<!--abb:komponenten-browser--> shows the browser, Figure 145<!--abb:komponenten-ansicht--> the view. The numbers in the picture match the list below it.

![The browser with the active component “Print head”](bilder/komponenten-browser.png)

1. The filled **circle** marks the active component.
2. The **band** lies behind the active component and everything in it.
3. The short **line** in front of another component has its colour.
4. The **eye** hides the component with everything in it.

![The view and the timeline with the active component “Print head”](bilder/komponenten-ansicht.png)

1. At the top left stands the **path** to the active component.
2. **To the assembly** makes the top component active again.
3. The counter in the timeline names the steps that are not shown right now. The other components are pale in the view.

**The colour:** Every component has a colour. It stands as a **vertical line** at the left of the component in the browser and as a stroke under its steps in the timeline. That shows you what belongs together. It does not change bodies or printing. You choose it in the menu of the component under **Properties…**. **Automatic** takes the first free colour. The top component is always grey.

**Arranging in the browser:**

| What you want | How to do it |
|---|---|
| Put a body into another component | Drag its row onto the component. If several bodies are selected, all of them go. Without dragging: right-click, **Move to component**. |
| Put a component into another one | Drag its row onto the other one, or use the same menu entry. If it is not possible, the reason stands at the pointer. |
| Rename | **F2** or **Rename** in the menu. |
| Hide and show | Click the **eye** of the component. Everything in it disappears too, including sketches and construction geometry. |
| Remove the container, keep the content | **Dissolve** in the menu. The content then lies one level higher. |
| Delete the component with everything in it | **Delete** in the menu or the **Del** key. |

When you move something, the part stays where it is, and the order of the steps does not change. The steps that only this body needs move along. If another body needs a sketch too, it stays, and the status bar names it.

> **Warning:** **Delete** removes everything in the component. A question always comes first. It says how many bodies and steps go and which steps in other components go too because they build on it. Ctrl + Z brings everything back in one step.

**The timeline of a component:** It shows only the steps of the active component and of the components in it. If the top one is active, it shows all of them.

- At the right it says how many steps are not shown now, for example **+12 in others**.
- If a step of another component changes a body of the active one, it stands in the row too, in the colour of its own component.
- The **rollback marker** always applies to the whole document. If you roll back, later steps of the other components are rolled back too. The timeline gives their number.
- If a step has failed that you do not see now, **1 error in “…”** stands at the right. A click on it activates the component and selects the step.

**Inserting a part several times:** If you need a part several times, for example three equal brackets, you insert it again instead of drawing it anew. All places are then **equal parts**: what you change on one applies to all of them.

1. Click the part in the view or choose its row in the browser.
2. Press **Ctrl + C**. The status bar says it is copied.
3. Point in the view at the place where it should go and press **Ctrl + V**. There is no window: the part sits there at once, on the face under the pointer. If you point at empty space, it stands at the same height as the copied one.
4. A **dashed line** shows which face it sits on, and at the bottom of the view it says for example **Bracket:4 · Changes apply to all 4**. The new part is selected, so you can move it right away.

In the browser equal parts stand in **one row with their number**, for example **Bracket ×4**. The row unfolds and shows each place on its own: **Bracket:1**, **Bracket:2** and so on. A number in the name only appears from the second one on. If one of them is chosen, the folded row shows its number, for example **No. 2**.

Figure 146<!--abb:teile-einsetzen--> shows an inserted part.

![A bracket put on the shelf board with Ctrl + V, with a dashed outline](bilder/teile-einsetzen.png)

1. The note names the new place and how many equal parts there are now.

**Moving a part:** A click on a part selects the whole part, and its row in the browser too.

- **Three arrows** in the colours of the axes appear on the part at once. Pull an arrow, and the part follows in that direction. Only when you touch the point in the middle do **rings** appear, which turn the part.
- While you pull, a **thin box** stays where the part stood, and the value stands at the dimension line. When you let go, the part is moved, and Ctrl + Z takes the whole pull back in one step.
- You can type over the value afterwards: click into the field, type for example **25** and press Enter. The part then stands exactly there, and it stays one single step.
- **Esc** or the **right mouse button** cancel a pull or an entry. The part stays where it was.
- A second click on a chosen part selects the face or edge under the pointer, for example for measuring. The arrows stay.
- **Several parts:** Hold Shift to add more parts. They move together. A click on the row of equal parts chooses all places.
- **With the keyboard:** Right-click the row in the browser or the part, **Move…**. The field is open at once. **Tab** goes through X, Y and Z and then through the three turns, Enter moves. With the key preset "Fusion-like" the key **M** opens the field too.

Figure 147<!--abb:teile-bewegen--> shows a part being moved.

![The middle bracket, pulled to the right with its arrow](bilder/teile-bewegen.png)

1. The row of equal parts names the chosen place.
2. The thin box shows where the part stood before.
3. The value at the dimension line can be typed over.

**Holding in place:** Right-click a part, in the view or in the browser, then **Hold in place**. A held part has a **pin** in its row and no arrows; it cannot be moved. If you move several parts together, a held one stays where it is. **Release** in the same menu frees it again.

**An own copy:** **Independent copy** in the menu inserts a copy with steps of its own, for example **Bracket copy**. Changes to it stay its own. **Make independent** turns one place of equal parts into a part of its own, where it stands.

**Parts built together:** If a part depends on another because a step of one changes the body of the other, both only move together. When you pull one, HalfCube first asks **Move together?** and names the steps that connect them. **Move together** joins them into one part, which you then move. **Cancel** or Esc leaves everything as it was. Figure 148<!--abb:teile-zusammen--> shows the question.

![The question "Move together?" for the shelf board and the pin](bilder/teile-zusammen.png)

**Isolating:** Right-click a place, for example **Bracket:2**, then **Isolate** shows only that one place. If you isolate the row of equal parts, you see all of them.

**Editing a part at its place:** If a part lies in the device several times, you edit it where it stands.

1. Double-click the part in the view, or the row of the place in the browser, for example **Holder:2**.
2. The part becomes active. The other parts are pale and stay where they are. The view does not jump.
3. At the top left you see the path, for example **Holder · Changes also apply to 3 more**. What you change now changes the part at all its places. Point at this note and it names the other places, for example **Holder:1, Holder:3 in Group**.

Figure 149<!--abb:teile-an-der-stelle--> shows a bracket that is open at its place.

![The middle bracket active at its place, the other parts pale](bilder/teile-an-der-stelle.png)

1. The note says how many more places your changes reach.

- **Origin, grid and axis navigator** now belong to the part. If it stands at a slant, the grid does too, and **Top** looks at the top of the part. New sketches and steps work in the coordinates of the part, also when it is turned. You can choose the planes and axes of its origin for steps.
- **What the other parts have** cannot be chosen for any step, neither as a face nor as an edge nor as a reference. Measuring, section and overlaps still work across all parts.
- **To the assembly** at the top left goes back. Switching to another place does not move the view either.
- The window remembers which place is active, not the file. It is no step for Ctrl + Z. If you delete the active place, the assembly becomes active.

**Taking over the shape of another part:** If a sketch needs the outline of another part, for example for a matching cut-out, you take it over as a **copy**. How, see section 8.7 under "Taking over from another part".

A part can also come from another project file and stay connected to it (see section 9.61).

You set how the band in the browser looks in the settings (see section 16.5).

## 9.53 Connections: putting parts together so they move

A **connection** says how two parts belong together: a door turns on the carcass, a drawer slides in it. You make one with two points, one on the part that moves and one it goes to. HalfCube then puts the parts together that way. A connection only exists when you make it, never on its own.

Connecting works as soon as the active component holds inserted parts (see section 9.52).

**Making a connection:**

1. On the tab **Bodies**, in the group **Assembly**, click **Connect**. A small window opens at the top left of the view.
2. Choose the **kind** first. The three common ones stand large: **Rigid**, **Turn** and **Slide**. The others are under **More**, each with one sentence.
3. Click the **point on the part that moves**, for example the edge of the door where the hinge will sit. It can be a flat or round face, a straight or round edge, or a vertex.
4. Click the **point it goes to**, for example the matching edge on the carcass. Now the part jumps to its place. This is a preview; the document has not changed yet.
5. If it sits the wrong way round, press **Tab** or click the button with the two arrows: the part shows the other position. A second Tab brings the first one back.
6. Click **Connect** or press Enter. The connection stands in the browser, and the window closes.

Making it is **one step** for Ctrl + Z: the connection and the jump of the part go back together. **Esc**, the **right mouse button** or **Cancel** end the tool; the part stays where it was.

Figure 150<!--abb:verbinden-fenster--> shows the window with both points. The numbers in the picture match the list below.

![The window "Connect" with the kind "Turn"; the door already sits in the carcass](bilder/verbinden-fenster.png)

1. The **kind** of the connection.
2. The two **points**, below each the part and what you clicked.
3. **Other position**, the same as Tab.
4. **Connect** makes the connection. While the position is still being worked out, the button waits.

**The kinds:**

| Kind | What the part may do | Example |
|---|---|---|
| **Rigid** | Nothing; it stays firmly on the other. | A handle on the door |
| **Turn** | Turn about one axis. | A door on the carcass |
| **Slide** | Slide along one axis. | A drawer |
| **Cylinder** | Slide along the axis and turn about it. | A rod in a hole |
| **Pin in slot** | Run with a pin in the slot and turn as it goes. | A flap stay |
| **Planar** | Slide flat on a face and turn on it. | A foot on the floor |
| **Ball** | Turn in every direction about one point. | A ball joint |

Figure 151<!--abb:verbinden-mehr--> shows the menu **More**.

![The menu "More" with Cylinder, Pin in slot, Planar and Ball](bilder/verbinden-mehr.png)

**As built:** If the parts already sit right, for example because you drew them that way, click **As built** after the two points. Then nothing moves: the connection keeps the position as it is.

**Which part moves:** The part of the first point moves. If it is held in place (see section 9.52), the other one moves instead. If both are held, the window says that one of them has to be free to move. A held part always stays where it is.

**In the browser:** Under the component stands the folder **Connections**. Folded, it shows how many there are. Each connection has a row with the symbol of its kind and its name, for example **Door – Carcass**. The symbol shows the kind. When the connection is not in its rest position, its value stands behind the name (see section 9.54).

- **Rename:** **F2** or **Rename** in the menu (right-click the row).
- **Delete:** **Del** or **Delete** in the menu. A question comes first. The parts stay where they are and no longer hang together. Ctrl + Z brings the connection back.

**In the view:** Each connection has a small **dot** with a short line along its axis. Point at it, or choose its row in the browser, and the sign shows the whole axis and, depending on the kind, the arc of the turn. A click on the sign chooses the row in the browser.

Figure 152<!--abb:verbindungen-ordner--> shows two connections in the browser and in the view.

![The folder "Connections" with door and drawer, the chosen connection in the view](bilder/verbindungen-ordner.png)

1. The folder **Connections**.
2. The chosen connection. Its bar for moving appears at the top left (see section 9.54).
3. Its sign in the view, with axis and arc.
4. The quiet sign of another connection.

**When a connection no longer fits:**

- **Reference missing:** You changed the part so that a point of the connection is gone. The row shows **Reference missing** and a warning sign. The parts stay where they are. Delete the connection and make it again.
- **Does not fit:** Several connections form a loop that cannot be met. Then, too, the parts stay where they are.

If a part changes, the connected parts follow its points by themselves. This is no step of its own for Ctrl + Z.

## 9.54 Moving connected parts

When a door is connected to the carcass, you can open and close it to see whether everything fits. Moving is purely geometric: the part follows the value you set. There is no weight, no force and no momentum, and at a limit the part simply stops. There is always just one position, the one you see.

**The bar:** Click the row of a connection in the browser, its sign in the view, or a part that a connection moves. At the top left of the view a bar appears with the symbol of the kind, the name and the kind of the connection.

1. Drag the **slider**. The part follows in the view while you drag. When you let go, it stays there. That is one step for Ctrl + Z. Esc while dragging puts everything back.
2. Or type the value into the **field** beside the slider, for example 75, and press Enter. For Turn it is an angle in degrees, for Slide a distance in the length unit of the document. Esc resets the field.

Left and right arrow on the slider move by 1, with Shift by 10. Kinds with two or three values, such as **Cylinder**, have one slider per value. A connection of the kind **Rigid** does not move. The bar says so.

After you let go, **the part stays where it is**. The button **Rest position** takes it back to the position you built it in. If it is already there, the button is grey. When a connection is not in its rest position, its row in the browser shows the value and a small button with a house. It does the same.

Figure 153<!--abb:teile-bewegen-leiste--> shows the bar of the door, opened to 70°.

![The bar of the connection "Door – Carcass" with slider, value and buttons; the door stands open](bilder/teile-bewegen-leiste.png)

1. The **slider**. The light strip is the range between the limits.
2. The **value** to type.
3. **Rest position**.
4. **Check motion**.
5. **Play**, with the arrow beside it for From, To and Duration.

**Limits:** While a connection is chosen, the view shows its way: for Turn an arc around the axis, for Slide a rail along the axis. The range between the limits is solid, the rest dashed. A dot shows where the part stands now. A small **diamond** sits at each end.

- **Drag:** Take hold of a diamond and drag it along the arc or the rail. Its value stands beside it. When you let go, the limit applies. That is one step for Ctrl + Z.
- **Type:** Click a diamond. A field opens beside it. Type the value and press Enter.
- **Remove:** Empty the field and press Enter. Then that end has no limit.

Limits are optional. When an end has no limit, its diamond is hollow and dashed, a little beyond the way the part has gone so far. Dragging it sets a limit. If the part stands outside new limits, it moves to the nearest limit in the same step. If you type a value beyond a limit, the part stops at the limit, and the bar says so.

Figure 154<!--abb:teile-bewegen-grenzen--> shows the limits of the door from 0° to 110°. Whether a part opens with positive or negative values depends on how the connection was made. If it opens with negative values, set the limits to match, for example −110° to 0°.

![The arc of the door with the two diamonds at 0° and 110°](bilder/teile-bewegen-grenzen.png)

1. The lower limit.
2. The upper limit, with its value to type.

**Check motion:** Click **Check motion**. HalfCube runs the connection in small steps from the lower to the upper limit and looks for overlaps with other parts. If an end has no limit, it goes half a turn each way for Turn, and as far as the part is large for Slide. Only parts that move against each other count. Meanwhile a progress bar with **Cancel** lies over the buttons. At the end the line under the bar says whether and where parts overlap, for example "1 overlap: "Carcass" and "Door" from 92° to 110°." Afterwards the parts stand where they stood before. The check runs only when you press the button, never while you drag, and does not change your document.

Figure 155<!--abb:teile-bewegen-pruefen--> shows the result for the door with the limits 0° and 110°: from 92° on, its edge at the hinge runs into the side of the carcass. So an upper limit of 90° fits.

![The bar of the door with the result of "Check motion"; the door stands at 100°](bilder/teile-bewegen-pruefen.png)

1. The result of the check.

**Play:** **Play** runs the connection once from its lower to its upper limit and back. The arrow beside the button opens a small window with **From**, **To** and **Duration** in seconds. This is only for looking: the document does not change, and **Cancel** stops it. For kinds with several values, HalfCube plays the first value.

**In the browser:**

- **Eye:** Each connection has its own eye in its row. It hides only its sign in the view. The connection still holds.
- **Suppress:** Right-click the row, then **Suppress**. The connection then holds nothing, and the parts stay where they stand. The row shows **Suppressed**. **Switch on** in the same menu undoes it. The parts then go where the value of the connection puts them.
- **Link:** Two connections can be coupled, for example two doors that open together. Right-click the row, then **Link …**. In the window, choose the connection it is to follow and the **Ratio**: 1 means the same amount, −1 the opposite way, 2 twice as far. When you move one of the two, the other follows. The limits of both apply together. Linking works only between connections of the kind **Turn** or **Slide**, and a connection that follows another cannot be followed itself. **Remove link** in the menu separates the two again.

Limits, rest position, eye, suppressing and links are saved with the document. The settings of **Play** apply only while the window is open.

## 9.55 Exploded view: looking at everything pulled apart

The **exploded view** pulls your piece of furniture or device apart so that you see every board and every screw on its own. It is only a view: everything stays built as it is. You need at least two bodies for it, but no components and no connections.

1. Click **Exploded view** in the view bar at the bottom (button 8 in section 10.3). Everything comes apart, and a panel with the slider opens above the button.
2. Drag the **slider**: 0 % means assembled, 100 % fully apart. Or type a number into the field beside it and press Enter.
3. Click **Exploded view** once more or press Esc. Everything goes together again. The next time you open it, the slider stands where you left it.

If the exploded view is to be part of a film, use the template **Explode** in Animation (see section 9.58).

The slider does not change your document and is no step for Ctrl + Z. Orbiting, zooming and **Fit all** work as usual.

Figure 156<!--abb:explosion-offen--> shows a bedside cabinet at 100 %: all boards of the carcass, the door and every board of the drawer stand on their own.

![The bedside cabinet pulled apart, below it the panel with slider, guide lines and choice of levels](bilder/explosion-offen.png)

1. The button **Exploded view**.
2. The **slider** and the field for the percentage.
3. **Guide lines**.
4. **One level** or **All**.
5. **Reset**.

**What goes where?** HalfCube goes only by where the parts lie and how they are connected:

- A part moves away from the middle of the whole, a body from the middle of its part. What lies farther out goes farther.
- A connected part moves away from its partner: a drawer along its rail, a pin or a wheel along its axis. A door hangs beside its hinge. So it moves away across it.
- If something small sits on something big, for example a handle on a door, it goes with it and also straight away from it.
- A part that is fixed stays where it is. Its bodies come apart all the same.

HalfCube does not check whether something is in the way. If two things lie badly, drag one of them further by hand.

**Guide lines:** Dashed lines show where each part belongs. The checkbox **Guide lines** hides them.

**One level or All:** If your device consists of parts that have several bodies themselves, you can choose. **All** pulls out every body. With **One level** only the topmost parts come apart, for example carcass, door and drawer, and each stays whole. If there is only one level, the choice is not there.

**Dragging further by hand:**

1. Click a part. It shows three arrows. Click it once more if you mean only the body under the pointer.
2. Drag an arrow. The part moves only straight in that direction. Beside the arrow you see how far it has been dragged by hand, counted for 100 %. Parts attached to it by connections come along. A handle comes along with its front.
3. Let go. That is one step for Ctrl + Z. Esc while dragging puts everything back.

A fixed part has no arrows. You can drag its bodies. If a component lies at several places, a dragged body counts at all of them.

Figure 157<!--abb:explosion-ziehen--> shows the door being dragged to the right.

![The chosen door with three arrows and the value beside the arrow being dragged](bilder/explosion-ziehen.png)

1. The arrow being dragged, with the value beside it.

**Reset** takes away everything you dragged by hand, in one step. Only what you dragged is saved with the document, not the slider.

**What pauses in the exploded view:** For building and measuring, the real position always counts. So HalfCube pushes everything together at once when you start a function, measure, open a sketch or activate another component. Analyses, sections, sketches and the signs of the connections are hidden meanwhile and come back afterwards. While the slider is above 0 %, so is the origin with its planes and axes. The eyes in the tree do not change. Pasting with Ctrl + V works only once the exploded view is closed. Export and bill of materials always take the real position.

## 9.56 Animation: showing parts in motion

An **animation** shows how your piece of furniture or device works: a door opens and closes, a drawer slides out, everything flies apart. HalfCube has its own **workspace** for this, a separate setting of the window with tools of its own.

**The model stays as it is.** What you move in the animation changes neither your part nor its dimensions. HalfCube only remembers what moves when and how far.

**Switching to Animation:**

1. Click the workspace button at the far left of the toolbar. It is named **Design**.
2. Choose **Animation** (“Show parts in motion”).
3. Going back works the same way: choose **Design** (“Sketch and build parts”).

In a narrow window the button shows only its symbol and the arrow. Figure 158<!--abb:animation-arbeitsbereich--> shows the menu.

![Switching between Design and Animation](bilder/animation-arbeitsbereich.png)

1. The workspace button.
2. The entry **Animation**.

If the button is grey, its hint says what to do first: **Finish the sketch first** or **Confirm or cancel the command first**.

**What happens when you switch:** The exploded view, the bar of a connection and a running measurement close. If a component was active, the animation shows the whole device. Back in Design it is active again. The view stays as you turned it. When you open a file, HalfCube always starts in Design.

Figure 159<!--abb:animation-fenster--> shows the window in Animation.

![The window in the Animation workspace](bilder/animation-fenster.png)

1. The tab **Move** with the groups **Templates** and **Add** (see section 9.58).
2. The sign above the view: the name of the animation and **The model stays as it is**.
3. The folder **Animations** in the browser (see section 9.59).
4. The **animation timeline**. It stands where the timeline of steps usually is (see section 9.57).
5. **Export video** (see section 9.60).

**What is locked in Animation:** Everything that would change the model is not available here. Locked buttons and menu entries give the reason: **Available in Design**.

| Only in Design | Also in Animation |
|---|---|
| Sketching, building and changing bodies, **Connect**, parameters, material | Orbit, pan and zoom, saved views |
| The eyes in the browser, copy and paste | **Display**, grid, see-through with AltGr, **Isolate** |
| Measure, analyses, **Check motion**: the parts are not where the model has them | New, Open, Save, Export |
| **Import…** (also dragging a file onto the window) and 3D printing | Undo and Redo |

The button **Exploded view** in the view bar is hidden here, because in an animation the exploded view is a movement of its own. **Export** always writes the model, never the position of the animation. The space bar does nothing in Animation.

## 9.57 Moving parts and the timeline

The easiest way to make an animation is to move a part. For that your device needs inserted parts (see section 9.52). Connected parts move along their connection (see section 9.53).

**Moving a connected part:**

1. Put the **play head**, the upright line in the timeline, where the movement shall begin. Click in the ruler with the seconds.
2. Click the part in the view, for example the door. The bar of the connection appears at the top left.
3. Drag the **slider** or type the value into the field and press Enter.

When you let go, the movement is in the timeline. It takes 1.5 seconds, and the play head jumps to its end. The first movement also makes **Animation 1**. If there is less room before the next movement of the same part, it gets shorter. If there is no room at all, the status bar says: **There is no room here, move the play head to a free spot**.

Figure 160<!--abb:animation-bewegen--> shows the door after the first drag.

![Moving the door to record a movement](bilder/animation-bewegen.png)

1. The **slider** of the connection.
2. The new bar in the row of the door.
3. **Start** and **Length** of the chosen movement.

> [!NOTE]
> Every further drag or typed value adds **another** movement, because the play head stands at the end of the last one. This is how opening and closing come about: drag to 90° once, then back to 0°. The bar of the connection says which applies: **New movement from …** or **Movement from … to … s**.

**Changing a movement later:** First click its bar or put the play head in the middle of it. Then dragging changes where it ends. If you move the slider with the arrow keys, all key presses stay in the same movement. If the value is already there, no movement is made. **Rest position** brings the part back to its position in the model.

**Moving a free part:** A part that no connection moves and that is not held in place shows arrows and rotation rings when you click it (see section 9.52). Drag one and let go: that is a movement too. One movement turns half a turn at most, the short way. For more turns use a connection of the kind **Turn**. While the animation has the device pulled apart, there are no arrows.

**Reading the timeline:** Every part that moves has a row. Its movements are **bars** in it, in the colour of its component. **Exploded view**, **View**, **Turntable** and **Text** each have a row of their own. A bar says in short what it does, for example **to 90°** or **back**. The timeline always shows the whole animation. It is five rows high, four in a low window. More rows you scroll.

**Changing a bar:**

- **Move:** Drag the bar in the middle.
- **Longer or shorter:** Drag one of its ends.
- **Type exactly:** Click the bar. **Start** and **Length** in seconds are shown at the top. Type the number and press Enter.
- **Gentle start:** With the box ticked (every movement begins like this) the part starts and stops softly. Without it, it moves evenly.
- **Delete:** Click the trash can or press Delete.

While you drag, the edges snap to other bars. Two movements of the same thing cannot overlap: the bar stops, and the status bar says how far it can go. Every change is one step for Ctrl + Z. Esc while dragging puts the bar back. Times go in tenths of a second. A movement takes 0.1 to 60 seconds, an animation at most 600 seconds.

Figure 161<!--abb:animation-zeitleiste--> shows the timeline with a chosen bar.

![Choosing a bar in the timeline](bilder/animation-zeitleiste.png)

1. The chosen bar.
2. Its fields: name, **Start**, **Length**, **Gentle start** and delete. For **View** and **Turntable**, **Set start view** comes on top (see section 9.58).
3. The ruler. A click in it sets the play head.

## 9.58 Ready-made templates, view, text and fading

The tools in the tab **Move** put in ready-made movements. Each is one step for Ctrl + Z. The movement begins at the play head. If the same thing is already moving there, it begins half a second after its last movement. Then HalfCube plays it once. You can change everything later in the timeline.

**Group “Templates”:**

| Button | What it puts in |
|---|---|
| **Open and close** | The chosen connection opens in 1.5 seconds, waits half a second and goes back in 1.5 seconds. |
| **Explode** | All parts move apart in 2 seconds. If they are apart already, they come together first. |
| **Assemble** | The parts come together. If there is no exploded view yet, the animation starts pulled apart and assembles in 3 seconds. If the parts are together, they fly apart briefly first. |
| **Turntable** | The view goes once around the device in 5 seconds. |

**Using Open and close:**

1. Click the part that shall open and close, or its connection in the browser.
2. Click **Open and close**.

With no part chosen, the status bar says what is missing. How far it goes depends on the **limits** of the connection (see section 9.54):

| Limits | How far it goes |
|---|---|
| Both | Between the limits, to the farther end and back. |
| None, **Turn** | 90° from the rest position. |
| None, **Slide** | Two thirds of the length of the moving part along its way. So a drawer stays in the carcass. |
| Only one | To the free side, by 90° or two thirds. If an upper limit lies above the rest position, up to that limit. If the upper limit is the rest position itself, the other way. |

> [!TIP]
> For doors and flaps, first set a limit in Design. Then each part goes exactly as far as it may.

**Group “Add”:**

- **View:** The camera goes to a saved view in 1.5 seconds (see section 11.2). Click the button and choose the view. If there is none yet, save one first.
- **Text:** A line of text at the bottom of the view, for 2.5 seconds. It fades in and out softly. The field in the timeline is ready at once: type your sentence and press Enter. A text has at most 200 characters.
- **Fade:** The chosen parts disappear in 1 second. If they are gone at that point already, they come back. With a chosen bar you switch between **Fade out** and **Fade in**.

**The start of the camera:** The view and the turntable start where your camera was when you put in the first of them. This is how you set another start:

1. Click a bar of the row **View** or **Turntable**.
2. Turn the view to where the animation shall begin.
3. Click **Set start view** at the top of the timeline.

Ctrl + Z takes it back.

Figure 162<!--abb:animation-text--> shows an animation with a text.

![A text over the view](bilder/animation-text.png)

1. The field for the words.
2. The text as the animation shows it.

## 9.59 Playing, warnings and the folder “Animations”

**Playing:** Click **Play** at the left of the timeline or press P. Another press pauses. Beside it you jump **To the start** and **To the end**. The clock shows the position and the length, for example **3.2 s of 10.5 s**. With the box **Repeat** the animation runs again and again. You can also drag the play head with the mouse, forwards and backwards.

If you turn the view while it plays, the view is yours until you play again or move the play head. If the computer is too slow, HalfCube leaves out single pictures, and the time stays right. If you set less motion in Windows, HalfCube does not play new templates by itself.

If several connections form a loop, HalfCube calculates their way in advance. Meanwhile the timeline says **Calculating …**, and playing waits a moment.

**Motion trail:** The box **Motion trail** draws the way of a part as a thin line in the view. Click another part to see its way. The line is only to look at. You cannot take hold of it.

**Warnings:** A warning sign on a bar means that something does not work as saved. Click the bar, and the sentence stands at the top of the timeline. Nothing is deleted or changed by itself.

| Message | What is going on | What you do |
|---|---|---|
| **The connection “…” no longer exists.**, **The part “…” no longer exists.** or **The view no longer exists.** | What the movement moves was deleted. The bar is red and dashed. | **Choose another connection**, **Choose another part**, **Choose another body** or **Choose another view**, depending on what is missing. Or delete the bar. |
| **Connection is suppressed** | The connection is switched off. The bar is pale and does nothing. | **Switch on** in Design. |
| **The connection has lost its reference** | A point of the connection is missing (see section 9.53). | Make the connection again. |
| **The part is fixed and stays put** or **A connection moves this part** | The free part must not be moved like this. | Delete the bar, or **Release** the part or change the connection in Design. |
| **Overlaps another movement** | Two movements of the same thing run at the same time. The one that begins later counts. | Move one of the bars. |
| **Only goes to …** | The value lies beyond a limit. The part stops at the limit. | Change the limit or the value. |
| **Only gets to …** | A loop of connections cannot go further. | Make the value smaller. |

The button for choosing again shows only targets that can make the same sort of movement: a turn for a turn, a slide for a slide. For connections, the moving part comes first and the connection in brackets.

Figure 163<!--abb:animation-warnung--> shows a movement whose connection was deleted.

![A movement without its connection](bilder/animation-warnung.png)

1. The message.
2. **Choose another connection**.

**The folder “Animations”:** It is in the browser below **Views**. In Design it appears as soon as there is an animation. A document can have many animations, for example one for the door and one for assembling.

- **New:** Click the **plus** at **Animations** and enter the name.
- **Show:** One click shows the animation in the timeline. A double-click opens it, also from Design.
- **Rename:** F2 or the pencil symbol in the row. A name has at most 80 characters.
- **Duplicate:** For a variant, with the symbol in the row or the menu (right-click).
- **Delete:** Delete or the trash symbol. A question comes first. The model stays as it is. Undo brings the animation back.

A warning sign on a row means that a movement has lost its part, connection or view.

Animations are saved with the document. An older HalfCube version that does not know them reports the file as coming from a newer version (`HC-FILE-005`). A document holds up to 100 animations with 1,000 movements each.

**Keys in Animation:**

| Key | What happens |
|---|---|
| P | Play or pause. You can change the key (see section 16.13). |
| Arrow left or right | Moves the chosen bar by 0.1 seconds. Without a chosen bar, the play head. |
| Page Up or Page Down | Play head 1 second forward or back while it has the focus. Home and End go to the start and the end. |
| Delete | Deletes the chosen bar. |
| Tab, then Enter | Reaches a bar and chooses it. |
| Esc | Cancels dragging or typing. Otherwise it stops the playing, then clears the choice. |
| 1 to 9 and 0 | Jumps to saved views as usual. |

## 9.60 Exporting a video

You can turn an animation into a **video**, send it on, or show it without HalfCube. The video is an MP4 file (H.264, a format almost every device plays) without sound. If it shall look like a photo, render a film instead (see section 9.67).

**Exporting a video:**

1. Switch to **Animation** and open the animation you want to show.
2. Turn the view the way you want to see it.
3. Click **Export video** at the right end of the tab row. In Design, **3D print** is there.
4. In the window, choose **Size**, **Frames per second** and **Content**.
5. Click **Export video**.
6. Choose the folder and the name. HalfCube suggests the name of the document, for a single animation together with its name.

If the button is grey, its hint gives the reason: nothing moves in the animation yet, or the 3D view is still starting. Videos are only available in the program on the computer.

Figure 164<!--abb:animation-video-fenster--> shows the window.

![The window “Export video”](bilder/animation-video-fenster.png)

| Setting | Choices |
|---|---|
| **Size** | **1280 × 720**, **1920 × 1080** (default) or **3840 × 2160** (4K, very sharp). |
| **Frames per second** | **30** (default) or **60**, for smoother movement. 4K works with 30 only: Windows may not play more. |
| **Content** | **This animation** (default) or **All in a row**, in the order of the browser. Animations without a movement are left out. |
| **File size** | A rough estimate. The finished file can be clearly smaller or larger, depending on what is shown. |

**What the video shows:**

- The picture is always **16:9**. From top to bottom you see as much as in the view in the window. Left and right follow from 16:9. So leave some room at the edges.
- If no **View** and no **Turntable** movement leads the camera, the camera is as it stands when you click.
- The video shows the parts with their appearance, the **Display** style, fading and texts. Sketches whose eye is open are shown too. Close their eye in Design if you do not want them.
- **Not** in the video: grid, origin, selection, arrows and handles, planes and axes of the construction, analyses and the motion trail.

**While the video is made:** The window shows how far it is, and after a short time how long it still takes. HalfCube is locked meanwhile (Figure 165<!--abb:animation-video-laeuft-->). You may minimize the window of HalfCube. The video is worked out picture by picture: a slow computer takes longer, and the video is just as smooth.

![The video is being made](bilder/animation-video-laeuft.png)

**Cancelling:** Click **Cancel**. If you press Esc or click the cross, HalfCube asks first. No half file stays behind. If there was a file with this name already, it stays as it was. It is only replaced when the new video is complete.

**Done:** The window names the file and its size (Figure 166<!--abb:animation-video-gespeichert-->). **Show in folder** takes you to it, **Close** ends the work. If something goes wrong, the window gives the reason and a code (see section 20.8). **Try again** takes you back to the choices.

![The video is saved](bilder/animation-video-gespeichert.png)


## 9.61 Part from file

You have already saved a part as a project of its own, a table for example, and need it in a bigger project, a living room for example. There are two ways. Both start with **File › Import…** (see section 14.9).

### As a copy or connected to the file

| Choice in the window | What you get | Right when … |
|---|---|---|
| **As a copy** (preset) | A part of its own. You can change everything about it here. After that it has nothing to do with the file. | you want to adapt the part here, or the file is only a starting point. |
| **Keep it connected to the file** | A **part from file**. It is changed only in its file. You get the new state here. | the same part should stay the same in several places, and you want to look after it in one place. |

A **state** is what a file held when it was last saved.

**How to connect a part to its file:**

1. Choose **File › Import…** and the project file (`.hcube`).
2. Under **Put into the document**, choose **Keep it connected to the file** (Figure 167<!--abb:datei-teil-einfuegen-->).
3. Read the note on the right. It says what the project records about the place of the file.
4. Under **New component**, enter a **name**, and under **Belongs to** choose where the part goes.
5. Click **Import**. A single **Undo** takes all of it out again.

![Inserting a part that stays connected to its file](bilder/datei-teil-einfuegen.png)

The part sits in the same place relative to the origin as in its file. It is stored completely in your project. So your project can be opened, calculated and exported even when the file of the part is missing. The selection sets, saved views, analyses and animations of the file do not come along.

**Is the file already there?** Then the window says: “This file is already here: …”. If that part holds another state, this is said too. You can **place** the existing part **once more** instead of connecting a second one.

**When it does not work:** The file is this project itself, or it contains it (that would make a circle). The file name cannot be used. The project already has 1000 parts from files. HalfCube then offers to insert the part as a copy.

### How to recognise such a part

In the browser, the row of the part has a **sign** with a file. In the timeline there is **one sign** with its name for the whole part. The **plus** next to it folds out its steps so that you can look at them (Figure 168<!--abb:datei-teil-zeichen-->).

![The signs of a part from file in the browser and the timeline](bilder/datei-teil-zeichen.png)

A **double-click** on the sign in the timeline says which file the part comes from. The window offers what fits at that moment, and **Detach from file**.

You also find all commands in the menu of the part (right-click in the browser or on the part, Figure 169<!--abb:datei-teil-menue-->) and in its **Properties…** (Figure 170<!--abb:datei-teil-eigenschaften-->). The properties also say in one sentence what HalfCube last learned about the file.

![The menu of a part from file](bilder/datei-teil-menue.png)

![The properties with the area “Part from file”](bilder/datei-teil-eigenschaften.png)

### What works on a connected part and what does not

The part belongs to its file. If you changed it here, your changes would be lost with the next new state. That is why its content is locked. If you try anyway, HalfCube says why it does not work.

| This works | This does not work |
|---|---|
| Renaming the part, giving it a colour, hiding it, making it transparent | Changing, deleting or reordering its sketches, steps, bodies and parameters |
| Moving it, holding it in place and placing it again with Ctrl + C and Ctrl + V | Putting something into it or creating a new component inside it |
| Joints, animations, selection sets and analyses with the part | Using its parameters and dimensions in your formulas. Use a parameter of your own. |
| Exporting and printing | Changing its material or appearance. If you choose one of them for another body, HalfCube makes a copy of its own. |
| Deleting the part as a whole | Putting the rollback marker between its steps |
| Making an **independent copy**: it can be changed freely and is not connected to the file | |

If a part from file holds another part from file, the inner one changes only together with the outer one.

### Getting a new state

When somebody has changed and saved the file, you get the new state:

1. Click the blue sign at the part, or choose **Get new state** in the menu.
2. The view shows at once how it would look with the new state. A list appears at the top left (Figure 171<!--abb:datei-teil-neuer-stand-->).
3. Read the list.
4. Click **Apply** to keep the new state, or **Leave it**. With **Leave it** everything stays as it was.

![The list for a new state with losses and “Please check”](bilder/datei-teil-neuer-stand.png)

While the list is open you cannot change anything else. After **Apply**, **one** step of **Undo** (Ctrl + Z) takes it all back.

**Reading the list:**

- **Bodies changed, new, removed:** What changes about the part, with the names.
- **Nothing measurable changes about the bodies:** For example, only names or parameters differ.
- **Losses** (with a warning triangle): A joint loses its face, is deleted or no longer follows another one. An animation loses movements. A selection set or an analysis loses its target. A light loses its place or its target; without its place it gives no light until you put it on a part again with **Place again**. If a joint loses something, the part stays where it is. You join it again afterwards.
- **Steps fail, as they do in the file:** The error is already in the file. Fix it there.
- **All joints hold:** Nothing is lost on your joints.
- **Please check:** These references stay, but they may point at something else now, for example “pointed at ‘Peg’, now at ‘Lid’”. Look at them after applying.

With a new state, your name, your colour, the places of the part, hiding, transparency and what you moved by hand inside it stay. Everything else comes from the file.

> [!NOTE]
> If the list says at the top that the file is **older** or went **another way**, or is **another file**, check especially carefully. With another file the joints probably do not fit any more.

If something else changes the document while the list is open, HalfCube takes nothing over. With **Check again** you get the list anew. If the file still holds the same state, the window says “No new state”. If the new state cannot be taken over, a message names the reason (code `HC-FILE-022`), and your document stays as it was. For example, the rollback marker stands before the part: then move it to the very end.

### When HalfCube checks by itself

HalfCube checks **without you doing anything** after you have opened a project and when the window gets the focus again (at most every 30 seconds). It reads nothing into your document and shows no window.

By itself HalfCube only looks at files that you have already chosen on this computer and that lie on a built-in drive. It looks **only when you click** **Check** at:

- files on a **network** (network drive)
- files in a **cloud folder**
- files on **another drive** that may not be built into this computer
- paths that lead through a link in the file system
- places that only the project names, for example after you received it from somebody else

**Check** looks at all parts at once.

### Signs and the line at the bottom

| What you see | Meaning |
|---|---|
| Grey sign with a file | Nothing to do. The file is the same, or HalfCube has not checked yet. The properties give the reason. |
| Blue sign | A **new state** is there. One click gets it. If it is only in the cloud, it is downloaded then. |
| Warning triangle at the sign | **File not found.** The part stays as it is. |

At the bottom, the status bar then says for example “2 parts have a new state” or “One file not found”. A click on the first shows the list (Figure 172<!--abb:datei-teil-neue-staende-->). A click on the second opens the properties of the part.

![The list of new states at the status bar](bilder/datei-teil-neue-staende.png)

The properties also name: file cannot be read, damaged, another project under this name, the place does not answer or the drive is missing. HalfCube changes nothing then.

### Getting all new states

If several parts have a new state, choose **Get all new states** in the list at the bottom, in the menu or in the properties.

1. HalfCube shows the list of each part, with “1 of 2”.
2. Click **Apply** or **Leave it** each time. **Stop** ends it.
3. At the end you see how many parts have the new state, were left as they were or were not updated.

Each part you take over is its own undo step. New states that are only in the cloud you get one by one.

### The file is missing or has another name

If HalfCube does not find the file, **Get new state** shows a message (Figure 173<!--abb:datei-teil-fehlt-->).

1. If the file is back, click **Check**.
2. If it is somewhere else, click **Other file…** and choose it.

![The message when the file is not found](bilder/datei-teil-fehlt.png)

**Other file…** is also there at other times, for example to switch the part to a new version. If it holds the same state, only the remembered file changes.

### Opening the file

**Open file** goes to the file of the part so that you can change it. HalfCube first asks about unsaved changes (see section 20.5). After saving, open your project again and get the new state. If the file is missing, the entry is grey.

### Detaching from the file

**Detach from file** makes it an ordinary part. You can then change it, and it no longer follows the file. Parts inside it that come from files of their own stay connected. **Undo** connects it again.

### What is in the file when you pass it on

If you pass your project on, it holds:

- the whole content of the part,
- the **file name** of the file (even if it contains your name),
- sometimes the **folder**, seen from the project (for example `../Parts`),
- an identifier of the file and a checksum of its state.

A full path is never in it. The folder is left out if it would give away your user or computer name, is too far from the project or is on another drive. Before connecting, the import window tells you what goes in.

Only **your computer** remembers the full place of the file (see section 20.9). Every uninstall deletes these places (see section 18.4).

### Limits

- If somebody continues two copies of the same file **separately**, the two can differ without HalfCube noticing. If things look the same (same kind, same name, same basis), HalfCube takes the difference for changed dimensions.
- The list does **not** say whether a movable chain of joints still closes with the new dimensions. Move it once after applying.
- Only HalfCube projects can be connected.

## 9.62 Render: a picture like a photo

**Rendering** means that HalfCube calculates a picture like a photo from your model, with light, shadows and surfaces. You can save the picture and pass it on, for example to show a piece of furniture before you build it. For this there is the **workspace** Render, a separate setting of the window with tools of its own.

**The model stays as it is.** Light, ground and format only apply to the pictures. Nothing about your part changes.

**Your first picture takes two clicks:**

1. Switch to **Render**.
2. Click **Render picture**.

You can also render a film, that is, a video (see section 9.67).

**Switching to Render:**

1. Click the workspace button at the far left of the toolbar. It is named **Design**.
2. Choose **Render** (“Make a picture like a photo”).
3. Going back works the same way: choose **Design**.

Figure 174<!--abb:rendern-arbeitsbereich--> shows the menu.

![The workspace menu with “Render”](bilder/rendern-arbeitsbereich.png)

1. The workspace button.
2. The entry **Render**.

If the button is grey, its hint says what to do first: **Finish the sketch first** or **Confirm or cancel the command first**.

Figure 175<!--abb:rendern-fenster--> shows the window in the Render workspace.

![The window in the Render workspace](bilder/rendern-fenster.png)

1. The tab **Picture** with the groups **Camera** and **Look**.
2. The **picture frame** in the view. What is inside it gets into the picture.
3. The panel with the tabs **Light** (see section 9.64) and **Appearance** (see section 14.4).
4. The button **Render picture** with the choice of quality and size (see section 9.65).
5. The **picture strip** with the model, your films and your pictures (see sections 9.66 and 9.68).

**What the picture shows:** It shows the model the way you see it now. Hidden bodies are missing. If you have **isolated** parts or switched on the **exploded view** before, the picture shows exactly that. Sketches, grid and origin are never in the picture.

**What is locked in Render:** Everything that would change the shape of your model does not work here. Locked buttons and menu entries name the reason: **Available in Design**.

| Only in Design | Also in Render |
|---|---|
| Sketching, building and changing bodies, parameters, material | Turning, moving and zooming the view, saved views |
| The eyes in the browser, copy and paste | **Appearance** (color and surface) |
| Measuring and analyses | **Isolate**, New, Open, Save, Export |
| Importing (also dragging a file onto the window) and 3D printing | Undo and redo |

## 9.63 Picture area, format and lens

The 3D view is your camera. Turn, move and zoom the model until you like it (see chapter 10). The **picture frame** shows what gets into the picture. Everything outside it is pale. At the top left you see **Picture area** with the format, for example **16 : 9**.

**Using a saved view:**

1. In the group **Camera**, click **View**.
2. Choose a view from the list.

If **View** is grey, you have not saved one yet. First save one in the browser under **Views** (see chapter 11).

**Choosing the shape of the picture:**

1. Click **Format**.
2. Choose a row. The frame changes at once.

| Format | Ratio (width to height) | Good for … |
|---|---|---|
| **Wide** (the default) | 16 : 9 | screens and presentations |
| **Classic** | 4 : 3 | photos in documents |
| **Square** | 1 : 1 | profiles and galleries |
| **Tall** | 4 : 5 | tall parts and pictures for the phone |

**Choosing the angle of view and blur:**

1. Click **Lens**.
2. Under **Angle of view**, choose **Wide**, **Normal** or **Far**. **Normal** is the default. **Wide** shows more of the surroundings, **Far** makes the part look flatter, like through a telephoto lens.
3. Drag **Background blur** to the right if the background should become soft. The default is 0 %.

You only see the blur in the finished picture, not on the model. With **Wide**, **Far** or blur, HalfCube shows the view in perspective (near things larger than far ones).

![Setting the angle of view and the blur](bilder/rendern-objektiv.png)

**Changing color and surface:**

1. At the top of the panel on the right, click the tab **Appearance**. The button **Appearance** in the group **Look** takes you there too.
2. Click a body in the model.
3. Click a tile, for example **Oak, natural**.

Everything else, including patterns and your own pictures, is in section 14.4.

## 9.64 Light and ground

To the right of the model is a panel with two **tabs** (pages that you choose by their name at the top): **Light** and **Appearance**. This section is about **Light**. First you choose a **mood**, which is a ready-made light. One click is enough.

| Mood | How it looks |
|---|---|
| **Studio** (the default) | Bright, calm light like in a product photo. |
| **Window light** | Soft light from the side, as at a window. |
| **Evening sun** | Warm, low sunlight with long shadows. |
| **Dark** | A dark room, the part stands out brightly. |

Figure 177<!--abb:rendern-stimmungen--> shows the same model in all four moods.

![The same model in the four moods](bilder/rendern-stimmungen.png)

The model in the view already gives you a rough idea of where the light comes from. Only the picture shows how it really looks.

Below the moods you can also use a **360° photo of your own** as light (see below). Below that is the section **Lights** (see section 14.4).

**Fine-tuning the light:**

1. Click **Fine-tune**. Four sliders unfold.
2. Drag a slider. The view follows at once. You can also click it and change it with the arrow keys.

| Slider | What it does | Range |
|---|---|---|
| **Direction** | Turns the light around the model. | −180° to 180°, default 0° |
| **Brightness** | Makes the picture lighter or darker. | −100 % to +100 %, default 0 % |
| **Shadow** | Makes the edges of the shadows hard or soft. | **hard**, **medium**, **soft** |
| **Light colour** | Makes the light bluish or yellowish. | **cool**, **neutral**, **warm** |

How hard or soft the shadow is you only see in the picture.

![The panel “Light” with the sliders unfolded](bilder/rendern-licht.png)

1. The four moods, below them **Your own light…** for a 360° photo of your own.
2. **Fine-tune** with the four sliders.

Further down the panel come the **Lights** (see section 14.4) and the **Ground**. Lights in a group can also get a **colour gradient** there.

**Choosing the ground:**

| Checkbox | What happens |
|---|---|
| **Reflecting floor** | The model is reflected in the floor. You only see this in the picture. |
| **No background** | The picture becomes see-through, only the shadow stays. Good for websites and catalogs. |

Both are off at first. With **No background** there is no floor. So **Reflecting floor** is grey then.

**Reset:** At the top of the panel, **Reset** puts the four sliders and the ground back to the default. The mood stays. You can also take back every change of light, ground and camera with **Undo**. These settings are saved with the project.

### A 360° photo of your own as light

**Your goal:** you want your model lit as in a certain room or outdoors. For this you use a **360° picture** instead of a mood. It is a picture that shows everything around the camera and stores light with a large range of brightness.

1. Click **Your own light…** below the four moods.
2. Choose a file and click **Open**. Reading takes a few seconds.

The photo now stands below the moods with a small preview and its name (Figure 179<!--abb:rendern-eigenes-licht-->). It is the background too.

![A 360° photo of your own as light](bilder/rendern-eigenes-licht.png)

1. Your photo. To the right: **Use another picture** and **Remove your own light**.
2. **Brightness** as a factor.
3. **Shadow** is grey, because the shadows come from the photo.

**The photo has to fit:**

- Format **.hdr** or **.exr**.
- Twice as wide as it is high.
- At least 32 and at most 16,384 pixels wide.
- At most 256 MiB (about 268 megabytes) large.

HalfCube makes larger photos 4096 pixels wide. The light looks just the same then. The photo is **saved in the project** and takes at most about 36 megabytes there. You no longer need the file on your computer. HalfCube does not save place, time, camera data or other details of the file, but it does keep the file name.

**What you can set with it:**

- **Direction** turns the photo around the model.
- **Brightness** is a factor, default **× 1**. The slider reaches from 1/32 to 32 times, because photos differ a lot in brightness.
- **No background:** the photo gives only light. You see your model and its shadow.

**What does not work with a photo:** **Shadow**, **Light colour** and **Reflecting floor** are grey. The floor comes from the photo and does not mirror.

**Back to a mood:** only one counts, photo or mood. Click a mood and the photo is gone. **Undo** brings it back. **Reset** sets back only the sliders and the ground, the photo stays.

The view shows the light only roughly and without the hard shadows of a sun. The picture shows how it really looks. The demo in the browser does not have this. Older versions of HalfCube cannot open a project with a photo of your own.

**If a file is refused,** HalfCube says why, and nothing changes:

| Code | Meaning | What helps |
|---|---|---|
| HC-LIGHT-001 | The file is not a 360° picture. | Choose a .hdr or .exr file. |
| HC-LIGHT-002 | This kind of file is not read. | Save it again in an image editor as .hdr or as a plain .exr with ZIP. |
| HC-LIGHT-003 | Too large or too small, or the project would be too large with it. | Use a fitting photo or remove things from the project that you no longer need. |
| HC-LIGHT-004 | Not twice as wide as high. | Use a 360° picture. |
| HC-LIGHT-005 | The file is damaged. | Download or copy it again. |
| HC-LIGHT-006 | Reading took too long or broke off. | Close other programs or use a smaller photo. |

If the photo of a project is missing or cannot be read, the row says **Missing. Why?**. When you render, HalfCube reports **Your own light is missing** (HC-RENDER-013). Choose the photo again or a mood.

## 9.65 Rendering a picture: size and quality

The button **Render picture** is at the top right. It has two halves. The left one starts at once. The right one shows the chosen **quality** and **size** and opens the choice.

**Choosing quality and size:**

1. Click the right half of the button.
2. Leave **Picture** chosen at the top. **Turntable** and **Video** are for films (see section 9.67).
3. Choose a row under **Quality** and one under **Size**. The menu stays open.
4. Close it with **Esc** or a click beside it.

HalfCube remembers your choice.

![Choosing quality and size](bilder/rendern-qualitaet.png)

**Size** is the number of pixels. It follows the format. These values apply to the format **16 : 9**. The menu always shows the values for your format.

| Size | Pixels at 16 : 9 |
|---|---|
| **HD** | 1280 × 720 |
| **Full HD** (the default) | 1920 × 1080 |
| **WQHD** | 2560 × 1440 |
| **4K** | 3840 × 2160 |

**Quality** decides how clean the picture gets. The higher the level, the smoother surfaces and shadows become, and the longer it takes.

| Quality | What it is for |
|---|---|
| **Draft** | For a quick look: check whether picture area and light are right. |
| **Standard** (the default) | For almost everything. |
| **Fine** | When Standard is not clean enough for you. |
| **Very fine** | For pictures that are shown large. |
| **Ultra fine** | The highest level. It takes longest. |

How long it takes depends on your computer, your model and your choice. After the first picture with a choice, the menu shows how long it took. While a picture is being made, the computer does not go to sleep by itself; the screen may turn off.

**Rendering a picture:**

1. Click **Render picture**.
2. Watch: the picture is made large in the place of the model. At first it is grainy, then it gets clearer and clearer.
3. At the bottom you see how far it is, with a bar. The time left is added as soon as it can be estimated reliably, mostly in the second half.

![The picture being made](bilder/rendern-entsteht.png)

1. The progress.
2. **Cancel**.

HalfCube takes the state at the moment you click. What you change afterwards does not get into the picture.

**Going on building while the picture is being made:**

1. Switch to **Design** and work as usual.
2. At the bottom, the status bar shows **Making picture** with a bar. A click on it takes you to the picture.
3. When it is done, the status bar tells you.

If you want to see the model again while still in Render, click **Model** in the picture strip, press **Esc** or drag over the picture with the mouse. The calculation goes on. Only one picture is made at a time.

**Cancelling:**

1. Click **Cancel** below the picture.

The picture stays as it was up to then and is called **Cancelled**. If there was nothing to see yet, no picture is made.

> [!WARNING]
> If you open another document or close HalfCube, a picture that is still being made is lost.

**If there is not enough memory:** HalfCube reports **There is not enough memory for this picture** (HC-RENDER-003). The button in the message, for example **Render in Full HD**, starts the same picture in the next smaller size. Closing other programs can help too.

**What does the calculating:** The **processor** of your computer calculates the pictures.

## 9.66 Your pictures

Below the view is the **picture strip**. **Model** is always on the left. Next to it are first the films of this PC (see section 9.68), then all pictures of the project, the newest first. A click shows a picture large. With the arrow keys you move along the strip.

**Back to the model:** Click **Model**, press **Esc**, or turn or zoom over the picture. A new light or another format also shows the model again.

Below the large picture is a bar with mood, quality and size (Figure 182<!--abb:rendern-fertig-->).

![A finished picture with the picture strip](bilder/rendern-fertig.png)

1. **Save as…**, **Copy** and **Delete picture**.
2. The picture strip.

**Saving a picture as a file:**

1. Click **Save as…**. In a narrow window the button is called **Save**.
2. Choose a folder and a name. HalfCube suggests a name ending in **-Picture**.
3. Click **Save**. The file is a **PNG** (a picture format that also keeps see-through areas).

**Copying a picture:** Click **Copy**. Then you can paste it into an e-mail, for example. The button shows **Copied** for a moment.

**Deleting a picture:**

1. Click the bin symbol below the picture, or choose the picture in the strip and press **Del**.
2. Confirm with **Delete**.

Deleting cannot be undone. Your model stays as it is.

> [!NOTE]
> New pictures are only in the project file once you **save** the project (Ctrl+S). The automatic backup does not include them. If HalfCube crashes before that, they are gone. As long as pictures are not saved yet, a note stands next to the strip.

**Room in the project:** A project holds at most 100 pictures with at most 128 MiB (about 134 megabytes) together. All files in the project together, that is rendered pictures, imported parts, meshes and surfaces, have a limit too. When a limit is reached, **There is no room for more pictures in the project** appears (HC-RENDER-011), and the message names the figures. Save the pictures you want to keep as files and delete them from the project, remove what else you no longer need, or render at a smaller size.

**If no picture is made:** The strip shows **No picture**, and the message names the reason with a code. Your project is unchanged.

| Code | Meaning | What helps |
|---|---|---|
| HC-RENDER-001 | The part for rendering does not start. | Restart HalfCube, otherwise install it again. |
| HC-RENDER-002, -004, -010 | Rendering crashed, got stuck or had an error. | Try again, otherwise report the error (see section 21.6). |
| HC-RENDER-003 | Not enough memory. | Choose a smaller size. |
| HC-RENDER-005, -006 | Model or picture too large. | Hide parts, move closer or choose a smaller size. |
| HC-RENDER-007 | No body visible. | Show a body in Design. |
| HC-RENDER-008 | The model could not be prepared. | Wait until everything is calculated and try again. |
| HC-RENDER-009 | The device for rendering reports an error. | Try again. If that does not help, report the error. |
| HC-RENDER-011 | No room in the project. | Delete pictures or other things you no longer need, or render at a smaller size. |

## 9.67 Films: turntable and video

Instead of a single picture, HalfCube can also render a **film**. A film is a row of pictures like photos, 30 pictures for every second. At the end you save it as an **MP4 video** (a video file that nearly every device plays) without sound.

There are two kinds:

| Kind | What you see |
|---|---|
| **Turntable** | The model turns once around its upright axis. Camera, light and ground stand still. At the end it starts over without a jump. |
| **Video** | An **animation** you have already made (see section 9.56), with light and surfaces as in a picture. |

This is not the same as **Export video** in Animation (see section 9.60). There the video is made quickly and looks like the 3D view. A rendered film looks like a photo and takes much longer.

> [!WARNING]
> A film can take **many hours**. Every single picture is calculated. An example: two simple boxes, quality **Standard**, on a very fast processor with 16 cores. In **Full HD** one picture took about 13 seconds. 8 seconds of film are 240 pictures, so about 50 minutes. In **4K** one picture took about 60 seconds, so the same film about 4 hours. On a slower computer or with a larger model it takes longer.

**Choosing picture, turntable or video:**

1. Switch to **Render**.
2. Click the right half of the button **Render picture**.
3. At the very top of the menu choose **Picture**, **Turntable** or **Video**.

The button is then named **Render turntable** or **Render video**. To the right of the model a tab **Turntable** or **Video** appears. **Light** and **Appearance** stay beside it. Figure 183<!--abb:rendern-film-drehteller--> shows the tab **Turntable**.

![Setting up the turntable](bilder/rendern-film-drehteller.png)

1. The **Duration**.
2. The **Direction**.
3. The **Preview**.
4. The **render time** and the space.

**Setting up the turntable:**

| Setting | Choice |
|---|---|
| **Duration** | A whole number from 3 to 30 seconds, 8 by default. One whole turn takes this long. Drag the slider or type the number. If the number does not fit, a red text says the rule. |
| **Direction** | **Left** (the default) or **Right**. With **Left**, what is in front moves to the left. |

The film begins with the view you see now. So turn the model first so that it looks the way the beginning shall look.

**Choosing the animation for a video:**

1. First make an animation in **Animation** in which something moves (see section 9.57).
2. In **Render**, choose **Video** in the menu of the button.
3. Click an animation in the tab **Video** or in the menu. Its duration is beside it.

If there is no animation with a movement, the button is grey. The tab then tells you what is missing.

In the video you see:

- the movements, the fading and the camera moves of the animation. If no **View** and no **Turntable** of the animation moves the camera, it stays as it is when you click.
- the texts of the animation, laid over the pictures.
- **not**: sketches, grid and origin, even if they are visible in the view.

**Watching the preview:**

1. Click **Preview** in the tab. For a turntable the model turns in the 3D view, for a video the animation plays.
2. Click **Stop**, press **Esc** or turn the view to end it. The preview of a video also ends by itself.

The preview calculates nothing and stores nothing. It shows the model as in the view, not yet as in a photo.

**What counts from Render:** Light, **Reflecting floor**, **View**, **Lens** and the surfaces count for the film too. Two things differ:

- A film always has the format **16 : 9**. As soon as **Turntable** or **Video** is chosen at the top, the picture frame has this format, and the frame says **What lies in the frame goes into the film**. The **Format** button is grey then. Point at it with the mouse to read why: **A film is always 16 : 9. The format applies to pictures only.**
- A film has no see-through background. **No background** counts for pictures only; the film gets the background of the light.

In a turntable you see the parts as in the view, also isolated or exploded. In a video **Isolate** and the **exploded view** do not count: it shows all visible parts, where the animation moves them. While something is isolated or exploded, the **Video** tab shows the line **Isolating and the exploded view do not apply to a video.**

**Quality and size:** Films come in **HD** (1280 × 720), **Full HD** (1920 × 1080, the default) and **4K** (3840 × 2160). If you chose **WQHD** for pictures, the film takes **Full HD**. The five **quality** levels are the same as for pictures (see section 9.65). Your choice counts for pictures and films. HalfCube remembers it, as well as **Duration** and **Direction** of the turntable. The chosen animation counts only until you close HalfCube.

**Estimating the render time:** In the menu the **Render time** is beside each quality. At the bottom of the tab and of the menu there is a box:

- **about … of rendering**, the number of pictures, the time for one picture and when the film would be finished if you start now.
- how much space the film needs on the PC at most. 8 seconds in Full HD need up to about half a gigabyte.

HalfCube estimates only from pictures your PC has already rendered in exactly this quality and size. Before that the box says **Time not known yet**. In the menu the column shows a dash, and the button says **Time unknown**.

**Rendering one picture as a test:**

1. In the box click **Render one picture as a test**.
2. Wait until the picture is calculated. **Cancel** ends the test.
3. Read the new estimate in the box.

The test picture is not kept. The estimate is rough: some pictures take longer than others.

If there is not enough space, the box says **There is not enough space for it**. HalfCube also always leaves 512 MiB (about 540 MB) free on the drive. Choose a smaller size or a shorter duration, or free some space.

**Starting the film:**

1. Click **Render turntable** or **Render video**.
2. Wait while **The film is being prepared** is shown at the bottom. **Cancel** ends this, and nothing is left.
3. After that HalfCube calculates one picture after the other.

HalfCube takes the state at the moment you click. What you change afterwards does not get into the film. But wait with changes to the model until the preparation is over, or the film may not start. After that you can go on working in **Design** and also open another document. A video can be 10 minutes long at most, as long as an animation.

## 9.68 While the film is rendering

**One calculation at a time:** While a film is being rendered, the buttons for pictures and films are grey, with the hint **A film is being rendered already**. While a picture is being made, no film starts. If you click **Resume** or **Render one picture as a test** while something else is being calculated, nothing happens. The status bar then says: **A picture or a film is being calculated already. Wait until it is finished, or stop it.**

**The computer stays awake:** While a film is being rendered, the computer does not go to sleep by itself. The screen may turn off.

**The film in the picture strip:** Every film has a tile in the picture strip. It shows a small picture, the kind, the progress in percent and a bar. A paused film carries a pause sign. One click shows the film large. Below it is the bar of the film (Figure 184<!--abb:rendern-film-halb-->).

![A half-finished film with its bar](bilder/rendern-film-halb.png)

1. The tile in the picture strip.
2. **Play** and the place in the film.
3. The progress: percent, finished pictures and time left.
4. **Pause**.

**Watching the finished part:**

1. Click the triangle on the left of the bar (**Play the finished part**). The finished pictures run again and again, also while the rest is being calculated.
2. Drag the dot on the line to choose a **place** in the film.

**Pausing and resuming:**

1. Click **Pause**.
2. Later click **Resume**.

Pausing only loses the picture that is being calculated. All finished pictures stay.

**Closing HalfCube:** If you close HalfCube, the film pauses. At the next start it **never** goes on **by itself**. The bar then says: **HalfCube was closed. The finished pictures are still there.** Click **Resume**.

> [!NOTE]
> Finish long films before you update HalfCube. After an update a film that was begun may not be able to continue (HC-FILM-004). You can still save the finished part.

**In other workspaces:** If you switch to Design, the status bar at the bottom shows the kind of film, a bar, the percentage and, if there is room, the time left. A click on it leads to the film. When it is finished or paused, the status bar tells you.

**Saving the film as a video:**

1. If the film is not finished yet, click **Pause** first.
2. For a finished film click **Save as…**. For a paused film click **Save up to here**.
3. Choose folder and name and click **Save**. The suggested name is that of the project the film comes from, followed by the kind, for example “Cabinet-Turntable”. If that project had not been saved yet, it is just the kind, for example “Video”.
4. Wait while **Writing the video** is shown. **Cancel** ends saving.

**Save up to here** writes the finished pictures from the beginning. The video is then shorter. The film itself stays, and you can resume it.

**Deleting a film:**

1. Click the trash symbol in the bar, or choose the tile and press **Delete**.
2. Confirm with **Delete**. **Keep** cancels.

A film without a saved video is gone after that. Videos you have saved already stay.

**Where films are:** Films are on this PC in the folder `%LOCALAPPDATA%\HalfCube Data\films`, **not in the project file**. So you see them in every project. They take up space until you delete them. The folder lies beside the program folder: an update and a new setup over the existing installation keep the films. If you uninstall through the setup, they are deleted after the page has named their number and size. After an uninstall without that page they stay (see section 18.4). Save what you want to keep as a video.

**When something does not work:** A message with a code appears over the view or with the film. Your project is unchanged.

| Code | Meaning | What helps |
|---|---|---|
| HC-FILM-001 | Not enough disk space. Before the start nothing was begun; during rendering the film pauses. | Free space on the drive, then resume. Before the start also: a smaller size or a shorter duration. |
| HC-FILM-002 | The system refused to read or write. | Try again. Another program may be holding the files, a virus scanner for example. |
| HC-FILM-003 | The model is too large for a film, or the film has too many pictures. | Hide parts that need not be seen, or choose a shorter duration. |
| HC-FILM-004 | The finished pictures come from another version. The film cannot continue. | Save the finished part or start the film again. |
| HC-FILM-005 | Stored data of the film cannot be read any more, so it cannot be continued. If it cannot be read at all, its tile says **Broken**. | If it still shows pictures, save them as a video. Then delete it and start again. |
| HC-FILM-006 | Another window of HalfCube is working on this film. | Continue there or close the other window. |
| HC-FILM-007 | The film no longer exists, perhaps deleted in another window. | Nothing to do. Start the film again if you need it. |
| HC-FILM-008 | A picture could not be calculated even after several tries. The film is paused. | **Resume**. If that does not help, start again in a smaller size. |
| HC-FILM-009 | A stored picture is missing or damaged. | **Resume**, then it is calculated again. |
| HC-FILM-010 | The motion could not be calculated. Nothing was begun. | Play the animation once and start the film again. |
| HC-FILM-011 | Nothing moves in the animation. | Choose an animation with at least one movement. |
| HC-FILM-012 | A fault in the program. Finished pictures are still there. | Try again. If that does not help, report the error (see section 21.6). |
| HC-FILM-013 | The demo in the browser cannot render. | Download the program. |
| HC-FILM-014 | The picture of the pattern on a surface was no longer there. Nothing was started. | Put the surface on the part again or choose another one, then start the film again. |

Codes you know from pictures (HC-RENDER, see section 9.66) or from saving a video (HC-VIDEO, see section 20.8) can appear too.

# 10 Moving and adjusting the view

The **view** is the large area in the middle of the main window. This is where you see your part in 3D. This chapter shows how to look at the part from all sides, get closer to it, and adjust the display to your work.

Imagine a **camera** looking at your part. When you move the view, you move the camera. The part stays where it is. Orbiting, panning and zooming never change your part.

**The most important things in brief:**

- With the mouse you pan with the middle button, orbit with Shift and the middle button, and zoom with the mouse wheel.
- The **view bar** at the bottom of the view gathers the most important switches.
- The **axis navigator** at the top right aligns the view to one side of the part.
- The **Start view** button beside the navigator takes you back to a fixed view.
- The **Opposite side** button directly below it shows the part from exactly the other side.
- If you hold the right Alt key (**Alt Gr**), all bodies are see-through for as long as you hold the key.
- Several views at once and saved views are described in chapter 11.

## 10.1 With the mouse

This is the default. It applies when the input device **Mouse** is chosen in the settings (see section 16.10).

| You want to | You do |
|---|---|
| **Pan** the view | Hold the middle mouse button and drag. The middle button is the mouse wheel, pressed down. |
| **Orbit** the view | Hold Shift and the middle mouse button and drag. |
| **Zoom** (closer or farther away) | Turn the mouse wheel. |

**Where the zoom goes:** The zoom goes towards the spot you point at. If you point at a body, the point under the pointer stays where it is. If you point at empty space, HalfCube uses a point at the depth of the middle of the view.

**What the orbit turns around:** While you can see the whole part, the view turns around the middle of the part. When you have zoomed in so far that it reaches past the edge, the view turns around the spot you point at. A small cross shows the point while you orbit. You can change this in the settings (see section 10.4).

**Getting exactly straight again:** You do not have to aim precisely to look at your part straight from the front again.

1. Orbit until the view is almost straight. The name of the view appears below the cross, for example “→ Front”.
2. Release the mouse button. The last bit turns by itself, and the view is exactly straight.

This works up to 6° beside a straight view. If you want to stay just beside it, turn only a little out of the straight view. As long as you stay below 6°, nothing moves back. In a sketch on a slanted plane, straight means looking exactly onto the sketch. It then says “→ Sketch plane”.

**Orbiting in fixed steps:** Hold **Ctrl** as well while you orbit. The view then turns in steps of 15°. If your own combination for orbiting already contains Ctrl or Alt Gr, **Shift** is the key for the steps.

**Back to the previous view:** Press **Alt + left arrow** or the back button on the side of your mouse. The view goes back to where it was before the last movement. **Alt + right arrow** or the forward button of the mouse goes forward again. HalfCube remembers up to 50 views, separately for each part of a split view. This changes nothing in your part and has nothing to do with **Undo**.

**Using other mouse buttons:** You choose which button orbits, pans and opens the ring menu (see section 16.10). This handbook always names the default.

**Without a middle mouse button:** If your mouse has no middle button, Alt does the job.

| You want to | You do |
|---|---|
| Orbit the view | Hold Alt and the left mouse button and drag. |
| Pan the view | Hold Alt and Shift and the left mouse button and drag. |

> [!NOTE]
> The left mouse button on its own never moves the view, not with your own mouse buttons either. You select with it (see chapter 12) and you draw with it. If you still want to move the view with the left button, use the buttons **Orbit**, **Pan** and **Zoom** of the view bar (see section 10.3).

**Changing the direction of the mouse wheel:** By default the mouse wheel zooms out when you turn it down. If you prefer it the other way round, change it in the settings.

| Setting | Choices | Default | Effect |
|---|---|---|---|
| **Input device** (tab “Navigation”) | Mouse, Touchpad | Mouse | applies at once |
| **Mouse wheel zoom direction** (tab “Navigation”) | Wheel down: zoom out · Wheel down: zoom in | Wheel down: zoom out | applies at once |

## 10.2 With the touchpad

A **touchpad** is the touch-sensitive surface of a laptop. To make it feel right, change the input device:

1. Click the gear in the title bar. The settings open.
2. Switch to the tab **Navigation**.
3. For **Input device**, choose **Touchpad**. The change applies at once.

Now this applies:

| You want to | You do |
|---|---|
| **Orbit** the view | Swipe with two fingers over the touchpad. |
| **Pan** the view | Hold Shift and swipe with two fingers. |
| **Zoom** | Pinch two fingers together (zoom out) or spread them (zoom in). |

Alt with the left button works here as in section 10.1, too: Alt and drag orbits, Alt and Shift and drag pans.

The zoom direction of the mouse wheel does not affect the touchpad. Pinching and spreading always keep their own direction.

## 10.3 The view bar at the bottom

The **view bar** sits at the bottom centre of the view. Figure 185<!--abb:ansicht-leiste--> shows it. The numbers in the picture match the table.

![The view bar at the bottom of the view](bilder/ansicht-leiste.png)

| No. | Button | What it does |
|---|---|---|
| 1 | **Orbit** with arrow | Switches on orbiting with the left mouse button. The small arrow beside it chooses the kind of orbit (see section 10.4). |
| 2 | **Pan** | Switches on panning with the left mouse button. |
| 3 | **Zoom** | Switches on zooming with the left mouse button. Drag up to zoom in and down to zoom out. |
| 4 | **Fit all** | Adjusts the view so that you see everything that is visible. |
| 5 | **Zoom to selection** | Fills the view with what you have selected. |
| 6 | **Display** with arrow | Opens the menu for the display style and the projection (see sections 10.8 and 10.10). |
| 7 | **Grid** | Shows or hides the grid (see section 10.9). |
| 8 | **Exploded view** | Pulls everything apart to look at it, and together again (see section 9.55). Hidden in Animation (see section 9.56). |
| 9 | **Selection mode** with arrow | Chooses how you select: window, freehand or paint (see section 12.2). |
| 10 | **Selection filter** | Sets what can be selected (see section 12.3). |
| 11 | **Select through** | Also selects parts behind others (see section 12.5). |
| 12 | **Layout of the views** | Splits the view into several windows (see section 11.1). |

**How to use Orbit, Pan and Zoom:**

1. Click the button, for example **Orbit**. It gets a coloured line at its lower edge. The mouse pointer turns into a hand.
2. Hold the **left** mouse button in the view and drag.
3. End the mode with **Esc** or by clicking the same button again.

The mode stays on until you end it. So you can drag several times in a row.

**Fit all and Zoom to selection:**

- **Fit all** adjusts the view that is active at the moment. With several views this is the highlighted one (see section 11.1).
- **Zoom to selection** acts on what you have selected in the view. If you have selected nothing there, HalfCube takes the row that is selected in the browser, if it stands for something visible. If nothing is selected, the button is dimmed. The hint text then says “Zoom to selection · select something first”.

**Dimmed buttons:** Some buttons are dimmed for a while. The hint text always names the reason.

- The selection buttons (no. 9 to 11) are dimmed while a sketch is open or a command such as **Extrude** uses the view. The same goes for **Exploded view** (no. 8).
- **Layout of the views** (no. 11) is dimmed while a sketch is open.
- **Orbit** is dimmed in a coupled view (see section 11.1).

**With the keyboard:** Tab reaches every button. Enter, Space or the Up or Down arrow opens a menu. The arrow keys move through the menu, Enter takes the entry. Esc or Tab closes the menu.

> [!NOTE]
> The buttons of the view bar switch only the **open window**. A window shows one document. Which display, projection, kind of orbit and grid a **new** window starts with is set in the settings (see sections 16.9 and 16.10).

## 10.4 The kind of orbit

There are two kinds of orbit:

| Kind | How the view behaves |
|---|---|
| **Free orbit** | You turn in any direction, also upside down. The view may tilt. |
| **Orbit with a fixed up axis** | The Z axis stays vertical, the horizon stays level. The view never tilts sideways. This is the default. |

The **up axis** is the Z axis. In the model it points up.

**How to change the kind:**

1. In the view bar, click the small arrow beside **Orbit**. The menu “Orbit” opens. Figure 186<!--abb:ansicht-menues--> shows it on the left.
2. Choose **Free orbit** or **Orbit with a fixed up axis**. The check mark shows the current kind.

The symbol on the **Orbit** button shows which kind applies at the moment. If you switch to the fixed up axis, HalfCube straightens a tilted view again.

![Three menus: orbit type, display and start view](bilder/ansicht-menues.png)

**Which settings there are:**

| Setting (tab “Navigation”) | Choices | Default | Effect |
|---|---|---|---|
| **Kind of orbit** | Free orbit · Orbit with a fixed up axis | Orbit with a fixed up axis | start value for new windows |
| **Orbit point** | Adapts · Under the pointer · View centre | Adapts | applies at once |

Section 16.10 explains what the three choices for the orbit point mean.

After a free orbit the view may be tilted. When you then orbit with the fixed up axis, it comes upright by itself over the first stretch. During a free orbit nothing is made straight by itself.

## 10.5 The axis navigator and the opposite side

The **axis navigator** sits at the top right of every view. It shows you how the view is currently lying. You use it to align the view to one side of the part. Figure 187<!--abb:ansicht-navigator--> shows it.

![The axis navigator: filled discs with letters, hollow rings for the opposite side](bilder/ansicht-navigator.png)

It has six ends, one for each side. Three ends are **filled discs**, three are **hollow rings**:

| Side | End | Letter | Colour in the standard theme |
|---|---|---|---|
| Right (axis +X) | filled disc | R | Red |
| Back (axis +Y) | filled disc | Bk | Green |
| Top (axis +Z) | filled disc | T | Blue |
| Left (axis −X) | hollow ring | L, only under the pointer | Red |
| Front (axis −Y) | hollow ring | F, only under the pointer | Green |
| Bottom (axis −Z) | hollow ring | Bm, only under the pointer | Blue |

Only the filled discs carry letters. The letters of the rings appear only when you point at a ring. The letters are the initials of the views (“Top”, “Back”, “Right” and so on). If you want to see X, Y and Z, change **Axis labels** in the settings (see section 16.6).

**How to use the navigator:**

1. **Click an end.** The view turns so that you look at the part from this side. A click on the disc “T” shows the view from the top.
2. **Click the same end again.** The view now shows the opposite side. “T” twice gives the view from below.
3. **Drag in the navigator** with the left mouse button. The view orbits. A drag of less than 4 pixels counts as a click.

If you point at an end with the mouse, a hint appears. It names the view and says what another click does, for example “Click again: Bottom”. With the keyboard you reach the ends with Tab and choose them with Enter or Space.

**The arrows around the navigator:** If the view looks exactly at one of the six sides and is upright, six arrows appear around the navigator.

| Arrow | What it does | Key |
|---|---|---|
| Two curved arrows at the top left and right | Turn the view by 90° to the left or right. | Shift + ← or Shift + → |
| Four arrows at the top, bottom, left and right | Tip the view to the neighbouring side in the direction of the arrow. | Ctrl + Shift + arrow key |

In the view from the top or from below, the curved arrows turn the picture on the screen. The view stays “Top” or “Bottom” while they do. If the view is oblique, the arrows are invisible. Their room stays reserved so that nothing moves. The keys do not work while you type in a text field.

**Coupled views:** In a coupled view (see section 11.1) the navigator is dimmed and carries a lock. Clicking, dragging and the arrows do nothing there. The hint text at the lock names the reason.

### The button “Opposite side”

**Your goal:** You want to see the part from exactly the opposite side, from any view.

The button **Opposite side** sits directly below the button **Start view**, to the left of the axis navigator. Its symbol shows two triangles mirrored about a vertical line. With several views, every view has its own button.

Figure 188<!--abb:ansicht-navigator-gegenseite--> shows it. The numbers in the picture: 1 start view, 2 opposite side, 3 axis navigator.

![The button “Opposite side” under the home view, left of the axis navigator](bilder/ansicht-navigator-gegenseite.png)

1. Click **Opposite side**. The view moves to the other side of the part.
2. Click again. The view moves back to the one you started with.

Only the viewing direction is reversed. These stay the same:

- the point you look at,
- the distance, that is the zoom,
- the projection (perspective or orthographic),
- the direction “up” on the screen.

The button works from any view: from a standard view such as “Front”, from the start view and from an oblique view that you turned by hand. It works in both projections and also while a sketch is open. Only the camera moves; your part stays as it is.

**The difference to clicking the same axis end twice:** A click on an end of the navigator always leads to one of the six standard views, upright and exactly aligned. **Opposite side**, in contrast, turns your current view around and leaves it otherwise as it is. An oblique view stays oblique.

For the four side views Front, Back, Right and Left the result is the same as a click on the opposite end. From the top and from below it is different. Both ways show you the underside, but the picture stands differently.

How the view “Top” lies on the screen depends on where you come from. It keeps the nearest quarter turn of the view before it. Coming from the view “Front”, Right (+X) is on the right of the picture. Coming from the start view, which looks obliquely from the front and the right, Back (+Y) is on the right of the picture. The table shows both cases:

| View | Right in the picture is | Up in the picture is |
|---|---|---|
| Top, coming from “Front” | Right (+X) | Back (+Y) |
| **Opposite side** from this view | Left (−X) | Back (+Y) |
| Standard view Bottom from “Front” (clicked “T” twice) | Right (+X) | Front (−Y) |
| Top, coming from the start view | Back (+Y) | Left (−X) |
| **Opposite side** from this view | Front (−Y) | Left (−X) |
| Standard view Bottom from the start view (clicked “T” twice) | Back (+Y) | Right (+X) |

**Opposite side** keeps what is up in the picture. Only right and left in the picture swap sides. It looks like turning over a sheet of paper about its vertical edge. The standard view “Bottom” holds the picture the other way round: what is right in the picture is the same as in the view “Top” before it, but the other side is up in the picture. The two pictures are turned by 180° against each other. Take the way that suits your work better.

Figure 189<!--abb:ansicht-gegenseite-vorher-nachher--> shows it coming from the view “Front”: on the left the view “Top”, on the right the picture after one click on **Opposite side**. Back stays up, and Right is now on the left. The boss sits on the top side and cannot be seen from below.

![The same part from above (left) and after one click on “Opposite side” (right)](bilder/ansicht-gegenseite-vorher-nachher.png)

**Coupled views:** In a coupled view (see section 11.1) the viewing direction is held. The button **Opposite side** is dimmed there and does nothing. The hint text names the reason: “Opposite side. The viewing direction is held. Top, front and right are coupled. Turn the coupling off to orbit.” The button **Start view** is missing in a coupled view; **Opposite side** then stands alone in its place.

Figure 190<!--abb:mehrfach-gekoppelt-gegenseite--> shows a coupled view. The numbers in the picture: 1 “coupled” in the header, 2 the navigator with a lock, 3 the dimmed button **Opposite side** with its hint text.

![In a coupled view “Opposite side” is dimmed and its hint gives the reason](bilder/mehrfach-gekoppelt-gegenseite.png)

**With the keyboard:** Reach the button with Tab. Enter or Space presses it.

## 10.6 The start view

The **start view** is the view you can return to at any time. At first it is **isometric**: You see the part obliquely from the front, the right and above. All three sides are visible evenly.

**How to return to the start view:**

- Click the button **Start view** (a house) to the left of the axis navigator.

The view turns to the start view and fits everything. With several views, every view has its own button. Coupled views (see section 11.1) have none. There, **Fit all** fits them together.

**How to set a start view of your own:**

1. Turn the view until you see the part the way you want it as a starting point.
2. Right-click the button **Start view**. You can also click the small arrow to the right of it. The menu “Start view” opens. Figure 186<!--abb:ansicht-menues--> shows it on the right.
3. Choose **Set current view as start view**.

HalfCube remembers only the **viewing direction**, not the zoom. The start view belongs to the document. It applies to all views and is saved with the file. Setting it is a step you can take back with **Undo**. When you open a file and with **New**, HalfCube shows the part from the start view.

The menu “Start view” has three entries:

| Entry | What it does |
|---|---|
| **Isometric** | Shows the part in the standard direction, fitted. Your own start view is kept. |
| **Set current view as start view** | Makes the viewing direction of the view the start view. Dimmed if it already is. |
| **Reset start view** | Goes back to isometric. Dimmed if you have not set one of your own. |

Below the entries it says what applies at the moment: “The start view is isometric” or “The start view is your own view”.

## 10.7 Display and grid (overview)

With the **display** you decide how HalfCube draws your part. Three things belong to it:

- the **display style**: whether you see faces, only lines or both (see section 10.8),
- the **grid**: a line grid as orientation (see section 10.9),
- the **projection**: how depth looks, perspective or orthographic (see section 10.10).

You switch them in the view bar. Display style and projection are in the menu **Display** (no. 6 in Figure 185<!--abb:ansicht-leiste-->), the grid has its own button (no. 7). Their choice applies only to the open window. What a **new** window starts with is set on the tab **3D view** of the settings (see section 16.9).

With several views (see chapter 11), display style and grid apply to all views together. The projection belongs to each view on its own.

## 10.8 Display styles

There are six display styles. Figure 191<!--abb:ansicht-darstellungsarten--> shows the same part in all six.

![The six display styles of the same part](bilder/ansicht-darstellungsarten.png)

| Display style | What the part looks like |
|---|---|
| **Shaded** | The faces are filled and shaded. No edges are drawn. |
| **Shaded with hidden edges** | Faces and edges. Edges behind a face appear dashed. |
| **Shaded with visible edges** | Faces and the edges you can see. Hidden edges are missing. This is the default. |
| **Wireframe** | Lines only. The part is see-through, all edges are visible. |
| **Wireframe with hidden edges** | Lines only. Visible edges are solid, hidden ones dashed. |
| **Wireframe, visible edges only** | Lines only. What lies behind a face stays out. |

Edges also include the outlines of curved faces.

**How to choose a display style:**

1. In the view bar, click the button **Display**. The menu opens. Figure 186<!--abb:ansicht-menues--> shows it in the middle.
2. Under **Display**, choose one of the six. The check mark shows the current one.

The symbol on the button shows the chosen style. The hint text names style and projection, for example “Display · Shaded with visible edges, Orthographic”.

At the very bottom of the menu is the entry **All opaque**. It is not part of the display style. It makes see-through bodies opaque again (see section 9.13).

| Setting (tab “3D view”) | Choices | Default | Effect |
|---|---|---|---|
| **Body display** | the six styles of the table | Shaded with visible edges | start value for new windows |

> [!NOTE]
> In the wireframe styles there are no faces to colour. The analyses that colour faces pause there: **Zebra**, **Curvature map**, **Environment map**, **Draft angle**, **Minimum radius**, **Accessibility** and **Mesh face groups** (see chapter 13).

### See-through on a key press

**Your goal:** You want to look through all bodies for a moment without changing any setting.

1. Hold the **right Alt key**. On a German keyboard it is called **Alt Gr**. It is the Alt key to the right of the space bar.
2. The view shows all bodies see-through for as long as you hold the key.
3. Let go of the key. The view looks as before.

Figure 192<!--abb:ansicht-durchsicht--> shows the same part normally and while the key is held.

![The same part normally (left) and while the right Alt key is held (right)](bilder/ansicht-durchsicht.png)

**What you see while you hold the key:**

- Every body is about **75 %** transparent. If a body is more transparent already (see section 9.13), it keeps its own value.
- Visible edges are solid, hidden edges dashed. The outlines of curved faces are visible. This holds in every display style.
- The grid, the axes and sketches show through the bodies.
- The ground shadow, ambient occlusion and reflections rest (see chapter 17). The colour faces of **Zebra** and **Curvature map** are hidden. A curvature comb stays visible (see chapter 13).

**What stays the same:**

- It is only a display. It is no step for **Undo** and changes neither your document nor a setting.
- Selecting and clicking work exactly as without the key. A click hits what it hits otherwise. If you want to select parts behind others, you need **Select through** (see section 12.5).
- The see-through look applies in all views and in an open sketch too.
- The **left** Alt key keeps its jobs: Alt + drag orbits the view, Alt + Shift + drag pans it, Alt + wheel pages through hidden hits (see sections 10.1 and 12.6).
- On a German keyboard you type [ and ] with Alt Gr + 8 and Alt Gr + 9. They still change the brush size of the selection mode **Paint** (see section 12.2). While you hold Alt Gr for that, the view shows the see-through look.

**When the key does nothing:** While the focus is in an input field, a choice field or a dialog, the see-through look does not start. The reason: in fields Alt Gr types characters such as @, € and brackets, and the view should not flash while you type. Click into the view first, then the key works. If you switch to another window while holding the key, the see-through look ends by itself.

**The difference to transparency:** The transparency from section 9.13 is set per body. It is saved in the project and stays. The see-through look on a key press applies to all bodies and only while you hold the key.

## 10.9 Grid

The **grid** is a net of fine lines. It lies flat in the XY plane (Top). It helps you to judge sizes and distances. When you zoom, the grid gets finer or coarser. While a sketch is open, it lies in the plane of the sketch.

The grid serves orientation only. It catches nothing: your lines do not snap to it.

**How to hide or show the grid:**

1. In the view bar, click the button **Grid**.
2. Another click switches back. When the grid is on, the button has a coloured line at its lower edge.

The hint text says “Grid · on, click to hide” or “Grid · off, click to show”. With the keyboard, Space toggles the button.

> [!NOTE]
> The grid and the **three axes of the origin** belong together: If you hide the grid, the axes and their labels disappear too. The planes and the origin point stay (see section 10.11).

| Setting (tab “3D view”) | Choices | Default | Effect |
|---|---|---|---|
| **Grid** | On · Off | On | start value for new windows |

## 10.10 Perspective or orthographic

The **projection** decides how HalfCube draws depth:

| Projection | What the picture looks like |
|---|---|
| **Orthographic** | Everything has the same size regardless of distance. Parallel edges stay parallel. This is the best way to compare dimensions. This is the default. |
| **Perspective** | The way the eye sees: What is farther away looks smaller. Parallel edges seem to converge. |

**How to change the projection:**

1. In the view bar, click **Display**. The menu opens (Figure 186<!--abb:ansicht-menues--> in the middle).
2. Under **Projection**, choose **Orthographic** or **Perspective**.

When you switch, the part keeps its size on the screen.

The projection belongs to the **active view** (see section 11.1). A coupled view always stays orthographic. The choice does nothing there.

| Setting (tab “3D view”) | Choices | Default | Effect |
|---|---|---|---|
| **Projection** | Orthographic · Perspective | Orthographic | start value for new windows |

## 10.11 Showing and hiding the origin

The **origin** is the point from which HalfCube measures everything. In the view it consists of:

- the **origin point**,
- **three origin planes**: Top (XY), Front (XZ) and Right (YZ). They form a small open corner. Their size on the screen stays the same when you zoom.
- **three axes**: X, Y and Z. The positive part is solid up to the edge of the planes. After that it is dashed and fades out. The negative part is dashed and paler.

At the end of each axis there is a small label. It never lies on a body: if it would, it moves outward along the axis until it stands clear. If there is no free place left, the label of that axis is left out. By default they read “Right”, “Back” and “Top”. You can set X, Y and Z (see section 16.6). If you point at a plane or axis with the mouse, a hint appears such as “XY plane · Top” or “X axis · points right”.

The origin also serves to create a sketch: You click a plane in the view (see section 4.1).

**How to hide the origin or a part of it:**

1. In the **browser** on the left, open the entry **Origin** if it is closed. To do so, click the arrow in front of it. Below it are the three planes and the three axes.
2. Click the **eye** at the right edge of the row. The eye of the row **Origin** hides the whole origin. The eye of a plane or axis hides only that one.
3. Click the eye again to show it again.

Figure 193<!--abb:ansicht-ursprung--> shows the origin with the entry opened in the browser.

![The origin: point, three planes and three axes, each can be hidden](bilder/ansicht-ursprung.png)

With the keyboard, you choose the row with the arrow keys and press V.

If the origin is hidden, the eyes below it are dimmed. Their hint text names the reason (“… hidden because the origin is hidden”).

What you have hidden belongs to the document. It is saved with the file. Every click on an eye is a step of its own for **Undo**.

**Two exceptions:**

- **While a sketch is open**, the view shows nothing of the origin. The sketch draws its own axis cross.
- **While you choose a plane for a new sketch**, the three planes always appear, even if you have hidden them. Otherwise you could not start a sketch. Afterwards they disappear again.

| Setting | Choices | Default | Effect |
|---|---|---|---|
| **Origin** (eye in the browser) | Shown · Hidden, for the origin, each plane and each axis separately | everything shown | belongs to the document, applies at once |

## 10.12 The ring menu

The **ring menu** puts the most important tools in a circle around the mouse pointer. You open it with the right mouse button, in the middle of the view, without moving to the toolbar. In the settings you can choose another mouse button for it (see section 16.10).

**Opening:** Press and hold the right mouse button for about a third of a second, and keep holding it. The ring appears around the spot where you pressed (see Figure 194<!--abb:ansicht-ringmenue-->).

![The ring menu: six tools in the ring (1), “Repeat last action” in the centre (2), the list for the body below it (3)](bilder/ansicht-ringmenue.png)

The ring has three parts:

1. **Six fields** with one tool each. In the view of a body they are **Extrude**, **Sketch**, **Press/Pull**, **Fillet**, **Hole** and **Measure**. In an open sketch they are **Line**, **Rectangle**, **Circle**, **Dimension**, **Trim** and **Coincident**. The name of the field under the pointer stands below the ring.
2. **The centre** is **Repeat last action**. It does the same as the Space bar (see section 3.3).
3. **A list** below the ring. If you point at a body or a component when you open it, the list shows its name with **Transparency**, **Physical material…** and **Appearance…**, the same as in the menu of a right-click (see section 9.13). In a sketch the list holds **Finish sketch**, **Construction line**, **Look at sketch** and **Undo**. If you point at empty space, the list holds only **Search all commands**. This entry stands at the end of every list and opens the command search (see section 10.13).

**Choosing:** There are three ways.

| You want | You do |
|---|---|
| Choose a field or an entry without letting go of the button | With the right button held, move onto the field or the entry and release there. |
| Click with the mouse | Release the right button on the spot where the ring opened. The ring stays open. Then click the field or the entry. |
| Choose with the keyboard | The arrow keys walk round the six fields, the centre and the list. Home and End jump to the first and the last entry. Enter or the Space bar chooses the marked entry. |

**The quick stroke:** You do not have to wait for the ring. Press the right button, move straight away in the direction of a field and let go before the ring appears. You choose the field in that direction and the ring never opens. A thin line and the name of the field show what you would choose while you move. With a little practice you choose the tools without looking.

**Closing:** Esc closes the ring without choosing anything. A click outside and the Tab key close it too. The focus then goes back to where it was.

**What is not possible is greyed out:** An entry you cannot use now is grey. Its reason stands in its row or below the ring, in the same words as in the hint of the toolbar, for example “Select a sketch first.” If you choose it anyway, the ring stays open and names the reason.

> [!NOTE]
> A **short** right-click stays as it was: it opens the menu of a body (see section 9.13) and, in a sketch, cancels what is not confirmed yet (see section 4.12). The ring menu opens only when you hold the button. A short click that drifts a few pixels still counts as a click. If you move quickly further than about six millimetres (24 pixels), it is a stroke. A shorter pull picks nothing and counts as a short click.

The ring menu opens with the **mouse** only. With the touchpad, a finger or a pen there is no ring menu in this version. It does not open over a dialog or an open menu either, nor while you drag with the left button. The hold time and the stroke length cannot be set in this version.

## 10.13 Searching for commands

The **command search** finds a command, a menu entry or a setting without you having to know which tab it is in. It shows a plain list and runs the entry you choose as if you had clicked the button of the toolbar.

**Opening:** There are three ways.

| You want | You do |
|---|---|
| Open the list at the mouse pointer | Press the key **S** while the pointer is over the window. The input line lies under the pointer, and the list stays entirely inside the window. |
| Open the list under the search field | Click the field **Search** in the title bar, to the left of the buttons **Undo** and **Redo**. At rest it shows the key S, when open it shows Esc. The list stands under the field and ends flush with it on the right. |
| Open the list from the ring menu | In the ring menu choose the entry **Search all commands** (see section 10.12). The list opens at the place of the ring. |

The key S does not open the list while you type into a field, while a dialog is open or while a menu is open. Then the letter belongs to the field, the dialog or the menu. With Ctrl, Alt or Shift it is another shortcut (Ctrl + S saves).

![The command search with the text “di”: the input line (1), an entry with icon, name, place, key and, grey, its reason (2), the name of a group (3)](bilder/ansicht-befehlssuche.png)

**Searching:** Type the start of a word, for example “fil” for **Fillet**. You can find several words in any order: “mat phys” finds **Physical material**. Capitals and accents do not matter. Only the name in the language of the interface is searched, and only at the start of a word. The part that fits the text is bold and underlined in the name (see Figure 195<!--abb:ansicht-befehlssuche-->).

Each entry shows an icon, the name, in small type the **place**, and on the right the **key** if it has one. The place says where you would find the command otherwise, for example “Body › Modify”, “Sketch › Create”, “File” or “Settings › Navigation”. The list has three groups in this order:

- **Commands**: the tools of the toolbar, in the tab **Body** and in the tab **Sketch**, plus the drawing tools.
- **Menu**: the entries of the menu **File**, **Undo** and **Redo**.
- **Settings**: every row of the settings dialog.

The search does not know objects of your document. You find bodies, sketches and components in the browser.

**Recently used:** When the input line is empty, the list shows the entries you chose last, the newest first, with a small clock icon. There are at most ten. With a text, the recently used hits stand first in their group. HalfCube keeps only these names, only on your computer, in the settings file, and works nothing out from them.

**Running:** The arrow keys walk round the list, Enter runs the marked entry, and the mouse chooses with a click. The list closes and the command runs exactly like a click on its button: it counts for **Repeat last action** (see section 3.3), and **Extrude** opens its dialog. An entry from the settings opens the settings dialog on the right page, scrolls to the row and marks it for a moment.

**Closing:** Esc closes the list without doing anything. A click outside and the Tab key close it too. The focus then goes back to where it was.

**What is not possible is grey:** An entry you cannot use now stays in the list, is grey and carries a lock icon. Its reason stands in its row, in the same words as in the hint of the toolbar, for example “Needs an open sketch.” Enter and a click on it do nothing. Whether an entry can be used does not change whether and where it stands in the list.


# 11 Several and saved views

So far you have used one view. HalfCube can do more: You split the view into up to four windows, each with its own camera. And you save camera positions so that you can jump back to them with one key.

## 11.1 Splitting the view into up to four windows

With a **layout**, HalfCube shows your part from several sides at the same time, for example from the top, from the front and from the right. Every **view** of the layout has its own camera. With four views the arrangement resembles a technical drawing. This is how you compare dimensions between the sides.

The layout is a working aid. It does not belong to the document and is not saved in the file. A new window starts with **one** view.

### Choosing the layout

1. At the right end of the view bar, click the button **Layout of the views** (no. 11 in Figure 185<!--abb:ansicht-leiste-->). Its symbol shows the current layout.
2. The list **Layout** opens. Figure 196<!--abb:mehrfach-aufteilung--> shows it.
3. Choose one of the five layouts. The check mark shows the current one.

![Choosing the layout of the views](bilder/mehrfach-aufteilung.png)

Every layout starts with these views:

| Layout | Arrangement | What each view shows |
|---|---|---|
| **One view** | one large view | Perspective |
| **Two side by side** | left, right | left Perspective, right Front |
| **Two stacked** | top, bottom | top Perspective, bottom Top |
| **Three, one large** | one large on the left, two small ones stacked on the right | left Perspective, top right Top, bottom right Front |
| **Four (2 × 2)** | four of equal size | top left Top, top right Perspective, bottom left Front, bottom right Right |

When you change the layout, every view gets this content again. The camera of your previous view is kept where possible.

In the symbol of the button, the **active view** is filled in. While you show one view alone (see below), no layout is ticked in the list.

### The header of every view

As soon as there is more than one view, every view has a **header** at the top. Figure 197<!--abb:mehrfach-vier--> shows four views. The numbers in the picture belong to this list:

1. **The name** of the view is in the header and is also a menu. Below it says whether the view is perspective or orthographic.
2. **“coupled”** with a chain link appears when the view is coupled (see below).
3. The button on the **right** of the header shows this view alone (see below).

![Four views, each with its own header](bilder/mehrfach-vier.png)

**How to choose what a view shows:**

1. In the header, click the name. The menu **This view shows** opens.
2. Choose **Perspective**, **Top**, **Front**, **Right**, **Left**, **Back** or **Bottom**. The check mark shows the current choice.

**Perspective** is the freely orbitable view. It starts with the projection from the settings (default orthographic, see section 10.10); its name in the header follows the projection and is then “Orthographic” or “Perspective”. The six others are **side views**: They look exactly at one side and are orthographic. The name in the header follows the camera. If you turn a side view obliquely, it is called “Orthographic”.

### The active view

Always **one** view is **active**. It is the view you last clicked in or in which you last turned the mouse wheel. Its header is tinted and has a coloured line at the bottom. The status bar names it, for example “View: Top (3 of 4)”.

The active view is the one these things act on:

- **Fit all**,
- the choice of the **projection** in the menu **Display**,
- the digit keys and the saved views (see section 11.2).

**Display style, grid and kind of orbit** apply to all views together. The buttons **Start view** and **Opposite side** and the axis navigator belong to each view on its own (see sections 10.5 and 10.6).

### Showing one view alone

With four views, each one is small. Show one alone when you want to look closely:

1. In the header, double-click the name. Or click the button on the right of the header. Or choose **Show this view alone** in the name menu.
2. The view now fills the whole area. At the top centre there is a tag with its name, for example “Top alone”, and the note “Layout Four (2 × 2) is remembered”.
3. Click **Show all views** in the tag, or the button on the right of the header. A double-click on the name also brings them all back. The layout is as before.

If you choose a layout from the list while one view is shown alone, the views come back in that layout.

### Coupling Top, Front and Right

The views **Top**, **Front** and **Right** can be **coupled**. Coupled means:

- They hold their viewing direction. You cannot orbit them.
- They pan and zoom together. A point of the part lies exactly above each other in “Top” and “Front”, and at the same height in “Front” and “Right”. This is how you read dimensions between the sides.

In the layout **Four (2 × 2)** they stand the way you know it from technical drawings: “Top” above “Front”, “Right” beside “Front”.

Coupling is **on** at the start. It applies only when at least two views are visible.

**How to switch coupling on or off:**

1. Open the list **Layout**.
2. Click **Couple top, front, right**. Below it says “Pan and zoom together, viewing direction held”. The check mark shows that it is on.

**How you recognise a coupled view:**

- The header says “coupled” with a chain link.
- The axis navigator is dimmed and carries a lock.
- The button **Orbit** is dimmed. The hint text says that you have to switch coupling off for this.
- The button **Start view** is missing. **Fit all** fits all coupled views together.
- The button **Opposite side** is dimmed. The hint text names the reason.
- The status bar adds “coupled”, for example “View: Top (3 of 4) · coupled”.

To orbit a view anyway, switch coupling off or choose **Perspective** for the view in the name menu.

> [!NOTE]
> **While a sketch is open, the layout stays as it is.** The button **Layout of the views** and the names in the headers are dimmed then. Finish the sketch to change the layout.

## 11.2 Saved views and the keys 1 to 0

You have set the part up exactly the way you often need it, for example from below onto a hole. Save the camera as a **saved view**. After that you can jump back there with a key at any time.

A saved view remembers:

- where you look from (camera position and viewing direction),
- how far you have zoomed in,
- whether the view is perspective or orthographic.

It does **not** remember the display style or the grid.

Saved views belong to the document. They are in the file, and you find them in the **browser** under **Views**. Figure 198<!--abb:mehrfach-gespeichert--> shows the entry with three views.

![Saved views in the browser: the key cap shows the key](bilder/mehrfach-gespeichert.png)

Behind the entry **Views** is the number of views. One row per view shows its name. A small box, the **key cap**, shows the key of the view.

### Saving a view

**With the plus in the browser:**

1. Set the camera the way you want to save it.
2. In the browser, click the **plus** at the entry **Views**. The hint text reads “Add a view from the current camera”.
3. HalfCube creates the view. It gets the **next free key** (1 to 9, then 0) and the name “View 1”, “View 2” and so on. The status bar reports, for example: “View 1” saved on key 1 · press 1 to jump back.

If all ten keys are taken, HalfCube creates the view without a key. A document holds up to **100** saved views. When you try to save a 101st view, HalfCube reports “The view could not be saved: the document already has 100 views”. Delete a view then.

If the 3D view has not started yet, the plus is dimmed.

**With the keyboard:**

1. Set the camera.
2. Press **Ctrl + digit**, for example Ctrl + 3.

The camera is saved on this key. If there was a view on the key already, **it gets the new camera** and keeps its name. If there was none, HalfCube creates a new view with a name such as “View 3”.

### Jumping to a view

You have three ways:

- Press the **digit key**, for example 3. The camera moves to the view on key 3. The digits of the number pad work too.
- In the browser, click the **row** of the view. The hint text reads “Name · click jumps to it”.
- In the context menu of the row, choose **Jump to view** (see section 11.3).

Jumping changes only the camera. It does not change your part or the document.

If there is no view on the key, the status bar says “No view is saved on key 5 · Ctrl + 5 saves the current one”.

The row of the view is **highlighted** as long as the camera stands exactly on it.

**When the digit keys apply:** They apply only while **no input field** has the focus and no dialog is open. If you type a number in a field, the digit belongs to the field. This is also true in a sketch while you are drawing something, for example when you have started a line: Then the digits are a value you type. **Ctrl + digit** for saving works even then.

Several views (see section 11.1): The keys and the plus act on the **active view**.

## 11.3 Editing a saved view

The row of a view offers four possibilities. If you point at a row with the mouse, three buttons appear on the right: pencil (**Rename**), circular arrows (**Update from current camera**) and bin (**Delete**). You find all possibilities in the **context menu**, too: Right-click the row or, with the row selected, press the menu key.

| You want to | How |
|---|---|
| **Rename** | Press **F2**, double-click the name or choose the pencil. Type the new name. |
| **Update from current camera** | Set the camera. Choose the circular arrows or, in the context menu, **Update from current camera**. Name and key stay. |
| **Assign or remove the key** | In the context menu, choose **Assign key…** or **Remove key**. |
| **Delete** | Press **Del**, choose the bin or, in the context menu, **Delete…**. |

### Renaming

1. The name becomes an input field, the text is selected.
2. Type the new name.
3. Press **Enter**. With **Esc** you discard the change. If you leave the field, a valid name applies as well.

A name must not be empty and has at most **80 characters**. If it is invalid, the field turns red and a message explains what is wrong, for example “Too long: 84 of at most 80 characters.”. An invalid name is never accepted.

### Changing the key

1. In the context menu, choose **Assign key…**. A small window shows the ten keys in two rows: 1 to 5 and 6 to 9, 0.
2. Click a key or press the digit on the keyboard. With the arrow keys you move from key to key.
3. A dot under the key shows that it is taken. A note says what happens. For example: Key 4 is free. Or: Key 2 belongs to “View 2”. It moves to “View 1”, and “View 2” is kept without a key.
4. With **No key** you take the key away from the view. With **Cancel** you close the window without changing anything.

You can still click a view without a key. Only jumping with the digit no longer works.

### Deleting

1. Press **Del** on the selected row or choose **Delete…**.
2. HalfCube asks: Delete view “Name”? The text says that only the saved camera position disappears. Your part and the other views stay.
3. Click **Delete**.

With **Ctrl + Z** you bring the deleted view back. Creating, renaming, updating and choosing the key are also steps you can take back with **Undo**.

# 12 Selecting

Before you do something with a part, you select it: you want to extrude a face, put a sketch on a face, make a body transparent or zoom to something. This chapter shows how you select in the view, which aids there are for it, and how you reach things that lie behind others.

## 12.1 Selecting in the view

**Your goal:** You want to select something in the view.

**With a click**

1. Point at what you want to select with the mouse. HalfCube **highlights** what a click would take.
2. Click. The highlighted thing is now selected. An earlier selection is replaced.

You can select:

- **Components.** A component bundles bodies that belong together. A single part lies in the component “Part”.
- **Bodies**
- **Faces** of bodies
- **Edges** of bodies
- **Sketch lines** of finished sketches
- **Areas of sketches**, that is, closed regions in a sketch (see section 12.4)

The origin planes cannot be selected. A click on an origin plane starts a new sketch on that plane instead, if nothing else lies under the pointer.

**Selecting more or less**

| What you do | Effect |
|---|---|
| hold **Shift** and click | **adds** to the selection |
| hold **Ctrl** and click | **removes** from the selection |
| click on an empty spot | clears the selection |
| press **Esc** | clears the selection |

If both keys are held, **Ctrl** wins: something is removed. The same goes for dragging a frame (see section 12.2).

**The status bar says what is selected.** If it is one thing, its name is there, for example “Selection: Face · Body1”. If there are several, there are numbers: “2 faces, 1 edge”. If nothing is selected, it says “Nothing selected”.

Next to the selection the status bar shows in bold when you have set something special: “Selectable: …” (a filter is off, see section 12.3), “Select through” (section 12.5) or “Brush 10 px” (selection mode Paint).

**Where you can select**

The three selection buttons are in the view bar at the bottom of the view (see section 10.3): **Selection mode**, **Selection filter** and **Select through**. They are off while a sketch is open or a command such as extruding uses the view. The hint text then says: “Not available while a sketch or a command uses the view”.

If **Orbit**, **Pan** or **Zoom** of the view bar is switched on, dragging with the left mouse button moves the view and selects nothing. Switch it off with **Esc** or by clicking the button again.

> [!NOTE]
> What you selected is not saved. The choice of selection mode, filters and **Select through** also applies only while HalfCube is running. After the next start the selection mode is **Window**, all filters are on and **Select through** is off.

## 12.2 The selection mode: window, freehand, paint

With a click you select one thing. If you want many at once, you drag out an area with the left mouse button. There are three modes for that.

| Selection mode | How you drag | What is selected |
|---|---|---|
| **Window** (default) | drag a frame from one corner to the opposite one | left to right: only what lies **entirely inside the frame**. Right to left: also what the frame **touches**. |
| **Freehand** | draw a loop with the mouse button held | clockwise: only what is **entirely enclosed**. Counter-clockwise: also what the line **touches**. |
| **Paint** | stroke over things like with a brush | everything the brush **touches** |

**How to change the mode**

- Click the button **Selection mode**. Each click jumps to the next mode: Window, Freehand, Paint, Window again. The key **W** does the same.
- Or click the small arrow beside it (“Choose selection mode”). The menu shows the three modes with an explanation (see Figure 199<!--abb:auswahl-menues-->, left).

![The menus for selection mode and selection filter](bilder/auswahl-menues.png)

**What you see while dragging**

Figure 200<!--abb:auswahl-arten--> shows the modes in the middle of a drag.

![The selection modes while dragging: window (two directions), freehand and paint](bilder/auswahl-arten.png)

- A frame from **left to right** has a solid line and a light fill. It takes only what lies entirely inside.
- A frame from **right to left** has a dashed line and hatching. It also takes what it only touches.
- With **Freehand**, a dotted line closes the loop from the end to the start. A dot marks the start.
- With **Paint**, a circle shows the size of the brush. The path stays visible as a trace.
- Next to the pointer there is a **tag**. It names the mode and the direction, for example “Window · left to right: enclosed only”, and counts what would be selected right now, for example “3 faces” or “nothing”. It follows the drag live. If its text is long, the tag wraps and stays in the picture.

**When you let go**, the selection stays. With **Shift** you add, with **Ctrl** you remove. If you press **Esc** during the drag, it is cancelled and the selection is as before.

**The size of the brush:** With **[** the brush gets smaller, with **]** bigger. The radius goes from 4 to 40 pixels in steps of 2. The start value is 10. When you paint with a finger on a touch screen, the brush is one and a half times as large. The status bar shows “Brush 10 px”.

**What a frame selects**

- A frame selects only what is **visible**. What lies behind another body does not count. **Select through** changes that (see section 12.5).
- For “entirely enclosed”, the **visible part** counts: a body counts as enclosed if everything you see of it lies inside the frame.
- A frame selects **everything the filters allow at once**: components, bodies, faces, edges and sketch lines. If it encloses a whole part, the status bar therefore shows several numbers. If you want only one kind, switch the others off in the filter (see section 12.3).
- A frame does not select areas of sketches. For those you click into them (see section 12.4).

## 12.3 The selection filter

The **selection filter** decides **what** can be selected. With it you switch off what is in your way. Example: you want to select an edge, but you keep hitting the face beside it. Switch **Face** off.

There are five filters:

| Filter | Selects |
|---|---|
| **Component** | components |
| **Body** | bodies |
| **Face** | faces of bodies |
| **Edge** | edges of bodies |
| **Sketch, construction** | lines of finished sketches, areas of sketches and construction geometry (planes, axes, points and coordinate systems) |

Default: **all five are on.**

**How to change the filter**

1. Click the button **Selection filter**, or press **Shift + F**. A menu with the heading “Selectable” opens (see Figure 199<!--abb:auswahl-menues-->, right).
2. Set or remove the tick in front of a filter.
3. With **Switch on all filters** you restore the starting state.

**What the filters do**

- A click on a body face selects the **face** if **Face** is on. If it is off, the click selects the **body**. If **Body** is off too, it selects the **component**. If all three are off, faces cannot be selected at all. They still hide what lies behind them.
- If **Edge** is off, click and highlight do not hit edges.
- If **Sketch, construction** is off, a click into a sketch area selects the face below it instead (see section 12.4).
- The origin planes are not part of the filters.

The hint text of the button **Selection filter** shows which kinds are on: “Selection filter · Component, Body, Face, Edge, Sketch, construction (Shift + F)”. If one is off, the status bar says, for example, “Selectable: Body, Edge”.

## 12.4 Selecting areas of sketches

An **area** is a closed region in a sketch, for example the inside of a circle. You select it to extrude it (see section 9.1) or to start a new sketch on its plane (see section 8.2).

1. Point into the area with the mouse. It is highlighted. There is no permanent fill. Figure 201<!--abb:auswahl-bereich--> shows the area under the pointer.
2. Click. The area is selected and stays highlighted.

![A sketch area is highlighted under the pointer](bilder/auswahl-bereich.png)

The status bar shows the area with its number and the name of the sketch: “Selection: Area 1 · Sketch2”. The numbers count the areas of a sketch.

Important:

- **Shown sketches only.** A sketch whose **eye** in the browser is off does not offer its areas when selecting. A click then hits the face below. In the **Extrude** command, areas of hidden sketches are available too.
- **Area before face.** If the area lies on a body face, it wins over the face. A click **inside** a circle on a plate selects the circle. A click **outside** every area selects the plate.
- **The filter decides.** If the filter **Sketch, construction** is off, a click selects the face instead of the area.
- **Right-click.** A right-click still means the body below. It opens the menu **Transparency** (see section 9.13).
- You select **several areas** with **Shift + click**. A frame does not select areas.
- **Text.** The letters of a text are regions, a hole in a letter (like in the “o”) is another region (see section 5.9).

With a selected area, **E** (or **Extrude**) starts with it at once. With a selected area, **Sketch** starts at once on its plane.

## 12.5 Select through

Normally you select only what you **see**. What lies behind a body is hidden and cannot be hit. **Select through** changes that: click, highlight and frame also take parts **behind others**.

**How to switch it on**

- Click the button **Select through** in the view bar. It stays pressed while it is on. A click on it switches it off again.
- Or press **Shift + X**.
- The default is **off**. When it is on, the status bar says “Select through”.

**What is different then**

- Under the pointer there is now a **stack** of everything: each face the line of sight passes through, plus edges and sketch lines near the pointer. It is ordered by the **distance from the eye**. The nearest comes first.
- Lines on a face count before the face they lie on.
- What lies behind a solid body is marked as **hidden**.
- A click takes the thing that is shown right now. That is the nearest one at first. How to reach the others is described in section 12.6.
- A **frame** then also takes what is hidden.

In the display style **Wireframe**, nothing hides a line. There edges and sketch lines count even without **Select through** (see section 10.8).

The **see-through look on a key press** (right Alt key, see section 10.8) changes nothing about what can be selected. It only makes the bodies see-through. A click and a frame hit exactly what they hit without the key.

## 12.6 Cycling through hidden hits

When **Select through** is on, a tag next to the pointer shows what lies under it (see Figure 202<!--abb:auswahl-treffer-->). It has these parts:

- the title, for example “Hit 2 of 3”,
- below it the name of the hit, for example “Face · Body1 · hidden”,
- two **arrows** (previous and next hit),
- the note “Alt + mouse wheel”.

![Select through: Alt + mouse wheel or the arrows switch the hit](bilder/auswahl-treffer.png)

**How to switch the hit**

- Hold **Alt** and turn the **mouse wheel**. Each step shows the next or previous hit.
- Or click the **arrows** in the tag. For that you can move the pointer onto the tag. The hit that is shown stays while you do.

At the end of the stack, cycling starts again from the beginning. The hit that is shown is highlighted in the picture. **A click selects exactly this hit.** If there is only one hit, the arrows are grey.

**Good to know:** The order depends **only** on the distance. Whether a body is transparent (see section 9.13) changes nothing: a transparent body is hit just like an opaque one.

> [!TIP]
> Alt + mouse wheel cycles only while **Select through** is on and at least two hits lie under the pointer. Otherwise the mouse wheel zooms as usual. **Ctrl + mouse wheel** always zooms.

# 13 Inspecting: measuring and analyses

This chapter shows how you check your part without changing it. There are two kinds of tools:

- **Measure** reads numbers: lengths, distances, angles, areas, volumes and coordinates (see section 13.5).
- An **analysis** is a checking display. It colours your part, lays lines or marks over it, or cuts the view open, so that you see what is going on with your part. An analysis never changes your part. It only shows something.

HalfCube knows twelve analyses:

| Analysis | What it is good for | Section |
|---|---|---|
| **Zebra** | Stripes show how smoothly faces blend into each other. | 13.2 |
| **Curvature map** | Colours the faces by their curvature. | 13.3 |
| **Curvature comb** | Draws teeth on edges and sketch curves. Their length shows the curvature. | 13.4 |
| **Section** | Cuts the view open at a plane and names the section area. | 13.6 |
| **Find overlap** | Shows where two bodies take up the same space. | 13.7 |
| **Centre of mass** | Shows the centre of the bodies together with their inertia: the centre of mass with materials, otherwise the centre of volume. | 13.8 |
| **Draft angle** | Shows whether a part can be pulled out of its mould in one direction. | 13.9 |
| **Minimum radius** | Shows where a rounding is tighter than a tool needs. | 13.10 |
| **Isocurves** | Lays a grid of lines on the faces. | 13.11 |
| **Environment map** | Mirrors a room on the faces. | 13.12 |
| **Accessibility** | Shows what a straight tool can reach from one direction. | 13.13 |
| **Mesh face groups** | Colours the faces of mesh bodies that a crease separates. | 13.14 |

The **curvature** says how strongly a curve or face bends at a spot. A straight line does not bend: Its curvature is 0. A small circle bends strongly, a large one weakly. The value is 1 divided by the radius and is given in the unit 1/mm.

## 13.1 Adding and managing an analysis

### Adding an analysis

1. In the toolbar, switch to the tab **Body**.
2. In the group **Inspect**, click the button **Analysis**. A menu opens. You can also click the **plus** at the entry **Analyses** in the browser. It opens the same menu.
3. Choose an analysis. A short explanation stands under each name. The menu orders the analyses under three headings: **Faces** (Zebra, Curvature map, Environment map, Draft angle, Minimum radius, Accessibility), **Bodies** (Section, Find overlap, Centre of mass, Mesh face groups) and **Curves** (Curvature comb, Isocurves). If the window is too low, the menu stands in two columns.

Figure 203<!--abb:analyse-menue--> shows the menu with its three groups.

![The menu “Analysis” with the groups Faces, Bodies and Curves](bilder/analyse-menue.png)

HalfCube creates the analysis, selects it and shows it. The status bar reports, for example, “Zebra 1 added”. The names count up: “Zebra 1”, “Zebra 2” and so on.

An entry in the menu can be dimmed. The hint text names the reason. A **Curvature comb**, for example, needs a sketch with lines or circles, or a body with edges. **Mesh face groups** need a mesh body (see section 13.14).

### The analyses in the browser

In the **browser** there is the entry **Analyses** with the number of analyses. Below it every analysis has a row:

- a symbol for the kind,
- its name,
- in small type, **what** it points at, for example the name of the component, “All bodies”, “Faces: 3”, “Edges: 2” or “Curves: 2 in Sketch1”,
- the **eye** at the right edge.

A **component** is a part of the document with its own sketches and bodies. If you have only a single part, there is one component. By default it is called “Part”.

Click a row to select the analysis. Below it, the field **Properties** appears with the settings of the analysis. Figure 204<!--abb:analyse-eigenschaften--> shows it. The numbers belong to this list:

1. The **entry** of the analysis with the eye.
2. The field **Properties**. At the top there is the symbol, the name and the word “Properties” (or “hidden”).

![An analysis in the browser with its properties](bilder/analyse-eigenschaften.png)

At the bottom of the field there is a note on how to read the display. It always has the same height. If something is not in order, the reason stands there.

### Editing an analysis

| You want to | How |
|---|---|
| **Hide or show** | Click the eye. With the keyboard, select the row and press **V**. |
| **Rename** | Double-click the row or press **F2**. Type the name and press Enter. Esc discards the change. The name may have at most 80 characters. |
| **Delete** | Press **Del** or choose **Delete** in the context menu. HalfCube asks whether you want to delete the analysis. Click **Delete**. Your part stays as it is. |
| **Open the context menu** | Right-click the row. The menu has **Show** or **Hide**, **Rename** and **Delete**. |

All changes are steps you take back with **Ctrl + Z**. The analyses are saved with the file. A document holds up to **200** analyses.

### Rules when several analyses run

The analyses behave in one of three ways:

- **They colour the faces:** Zebra, curvature map, environment map, draft angle, minimum radius, accessibility and mesh face groups. For each body only **one** of these analyses colours at a time. If you show one or add a new one that colours the same body, HalfCube hides the other. The status bar says so, for example: “Zebra 1 added · Curvature map 1 hidden, because only one analysis colours a body”.
- **They cut the view open:** the section. Only **one** section is shown at a time (see section 13.6).
- **They lay something of their own over the part:** curvature comb, isocurves, find overlap and centre of mass. They hide no other analysis and no other analysis hides them.

### When an analysis shows nothing

- **A wireframe display is on.** The analyses that colour faces need faces. The note reads “A wireframe has no faces. The analysis pauses until faces are shown again.” Click **Show shaded**. This switches to “Shaded with visible edges” (see section 10.8).
- **The analysis is hidden.** The eye is crossed out. Click it.
- **The target is empty.** The note reads “The target holds nothing that can be analysed right now.”
- **The target names faces or edges that no longer exist.** This happens when you change your part. HalfCube skips them and says how many there are.
- **A body of the target is not being computed right now.** Its step is suppressed, lies behind the rollback marker or has failed (see sections 9.11 and 9.12). The body then has no face and no edge for the analysis to work on. The note in the properties names the case, for example “The body “Body1” is not computed right now: its step “Extrude1” is suppressed.” For several bodies it says, for example, “2 bodies are not computed right now: their steps are suppressed.” In the same way it says “… their steps are behind the rollback marker.” or “… their steps failed.” If the reasons differ, the note reads “2 bodies are not computed right now (step suppressed, rolled back or failed).” This also holds for a curvature comb on the edges of such a body. When the body is computed again, the analysis shows it again.
- **The calculation failed.** There is a warning sign in the row. The note names the error code and the message of the engine. The **engine** is the part of HalfCube that calculates the part.

Figure 205<!--abb:analyse-nicht-berechnet--> shows the note in the properties of a zebra analysis whose body is not being computed.

![The properties of an analysis say why nothing is drawn](bilder/analyse-nicht-berechnet.png)

> [!NOTE]
> The colours and stripes of the analyses do not depend on the light. The graphics quality settings (see chapter 17) do not change them. They look the same while you orbit and when the view stands still.

## 13.2 Zebra

The **zebra** lays stripes over your part, as if a striped environment were mirrored in it. You see how smoothly faces blend into each other. Figure 206<!--abb:analyse-zebra--> shows an example.

![Zebra: the stripes show how smoothly the faces blend into each other](bilder/analyse-zebra.png)

**How to read the zebra:**

- If the stripes run **smoothly** from one face into the next, the faces blend with **continuous curvature**. That means: without a kink and without a jump in the bend.
- If the stripes start **suddenly denser** on the next face, the faces are only **tangent-continuous**: without a kink, but the bend changes abruptly. A straight line that turns into an arc is an example.
- If the stripes jump against each other at an edge, the part has a **kink** there.

**How to add a zebra:** In the menu **Analysis**, choose the entry **Zebra** (see section 13.1). At first it points at the active component.

**The properties of the zebra:**

| Property | Choices | Default | What it does |
|---|---|---|---|
| **Targets** | the name of the component · **All** · **Face** | the component | Which bodies the zebra shows: all bodies of the component, all bodies of the document, or only chosen faces. |
| **Direction** | Horizontal · Vertical · Diagonal (three symbols) | Horizontal | The direction in which the stripes run. |
| **Spacing** | 6°, 10°, 14°, 20°, 28° (slider with five steps) | 14° | How far apart the stripes are. A smaller value gives more stripes. |
| **Fixed to** | Environment · View | Environment | What the stripe direction is tied to (see below). |
| **Accuracy** | Fine · Very fine | Fine | How finely HalfCube calculates the faces for the analysis. |
| **Show edges** | On · Off (check box) | On | Whether the edges of the body are drawn over the stripes. |

All properties apply at once. You see them on the zebra while you change them.

**Choosing individual faces:**

1. For **Targets**, choose **Face**.
2. In the view, click the faces the zebra should show. Another click takes a face out again.
3. Press **Esc** to end the choice.

**What “Fixed to” means:** With **Environment** the stripe direction is fixed in space. “Horizontal” means: around the vertical axis Z. With **View** it is tied to the camera. “Horizontal” then means: horizontal on the screen, even if you tilt the view.

## 13.3 Curvature map

The **curvature map** colours the faces by their curvature. This lets you see at a glance where a face bulges outwards or inwards and where it stays flat. Figure 207<!--abb:analyse-kruemmungskarte--> shows an example with the colour bar.

![Curvature map with colour bar](bilder/analyse-kruemmungskarte.png)

Every spot of a face has two bends: the strongest and the weakest. The curvature map calculates one value from them, which you choose under **Kind**:

| Kind | What it shows |
|---|---|
| **Mean** | The average of the two bends. Positive means bulging outwards (convex), negative inwards (concave). This is the default. |
| **Gaussian** | The product of the two bends. A plane and a cylinder have the value 0. A dome is positive, a saddle negative. |
| **Maximum** | The stronger of the two bends, without a sign. |

**The properties of the curvature map:**

| Property | Choices | Default | What it does |
|---|---|---|---|
| **Targets** | the name of the component · **All** · **Face** | the component | As for the zebra (see section 13.2). |
| **Kind** | Gaussian · Mean · Maximum | Mean | Which value is shown (see the table above). |
| **Range** | Automatic · Fixed | Automatic | Which values the colour bar covers. |
| **from** and **to** | two numbers | −0.1 to 0.1 (for Gaussian −0.01 to 0.01) | The limits of the range. You can edit them only with **Fixed**. |
| **Accuracy** | Fine · Very fine | Fine | As for the zebra. |
| **Show edges** | On · Off (check box) | On | As for the zebra. |

### The colour bar

At the lower left of the view the **colour bar** appears. It belongs to the selected curvature map, otherwise to the first one that is shown. It is there for reading only. It shows:

- at the top the name of the value and the unit, for example “Mean curvature H in 1/mm”. For Gaussian the unit is 1/mm².
- a colour gradient with five marks and, under it, the value at each mark,
- under the gradient words or radii: for **Mean** “concave”, “flat”, “convex”, for **Gaussian** “saddle”, “flat, cylinder”, “dome”, for **Maximum** the radius (R) for each value,
- at the bottom a note on the range.

Warm tones (brown and orange) stand for concave, light ones for flat and cool ones (blue) for convex. For **Maximum** the gradient runs from light (flat) to deep violet (strongly curved).

### Setting the range

- **Automatic:** The range reaches far enough that 90 percent of the area lies inside it. Larger values show the end colour.
- **Fixed:** You set the limits yourself. Values outside show the end colour.

**How to set fixed limits:**

1. For **Range**, choose **Fixed**. The fields **from** and **to** can now be edited.
2. Type the limits as a number, for example 0.05. The decimal point is the decimal sign.
3. Press Enter or leave the field. HalfCube takes over a valid range.

If a value is invalid, the field turns red and a message says why:

- “Not a number: please enter a number like 0.1.”
- “The upper end must be greater than the lower end.”
- For the maximum curvature: “For the maximum curvature the upper end must be greater than 0.”

When you change the **Kind**, HalfCube looks at the range:

- If you have not changed the range, it gets the start value of the new kind. The start value is −0.1 to 0.1 for **Mean** and **Maximum** and −0.01 to 0.01 for **Gaussian**. Gaussian has a different unit from the other two.
- If you have changed the range, your numbers are kept for every kind.

## 13.4 Curvature comb

The **curvature comb** lays **teeth** on edges and sketch curves. The length of a tooth follows the curvature at that spot: Where the curve bends strongly, the tooth is long. Where it is straight, there is no tooth. Figure 208<!--abb:analyse-kamm--> shows the comb on the round edge of a boss.

![Curvature comb on the edge of the boss](bilder/analyse-kamm.png)

**How to read the comb:** If the length of the teeth jumps, the curvature jumps. A line that turns into an arc is only tangent-continuous at that point (see section 13.2). The comb shows the jump as teeth that suddenly start.

**How to add a curvature comb:** In the menu **Analysis**, choose the entry **Curvature comb** (see section 13.1). The comb starts on the selected sketch. If none is selected, HalfCube takes the newest sketch with at least one curve, otherwise the first edge of the first body. Sketch curves are lines, circles, arcs, ellipses, splines and conics. A text has no comb. **Sketch** leaves construction lines out. With **Curve** you can select them.

**The properties of the curvature comb:**

| Property | Choices | Default | What it does |
|---|---|---|---|
| **Show on** | Edge · Curve · Sketch | the sketch, otherwise an edge | Where the comb lies: on chosen body edges, on chosen sketch curves or on a whole sketch. |
| **Teeth** | 30, 60, 100, 160, 260 (slider with five steps) | 100 | How many teeth the comb has. |
| **Length** | ×10, ×20, ×40, ×80, ×160 (slider with five steps) | ×20 | How long the teeth are at the same curvature. A larger factor makes small curvatures visible. |
| **Show envelope** | On · Off (check box) | On | Whether a line joins the tips of the teeth. |
| **Side** | Outside · Inside | Outside | On which side of the bend the teeth stand: outside, or inside towards the centre of the curvature. |

**Choosing edges or curves:**

1. For **Show on**, choose **Edge** or **Curve**.
2. Click **Choose edges** or **Choose curves**. The button now reads **Done**.
3. In the view, click the edges or sketch curves. Another click takes them out again. The chosen ones are marked.
4. Click **Done** or press **Esc**.

For **Sketch** you choose the sketch from a list of the sketches that have at least one curve that is neither a text nor a construction line.

## 13.5 Measure

With **Measure** you read numbers off your part: the length of an edge, the area of a face, the volume of a body, the distance and the angle between two things. The tool **only reads**. The model stays as it is, nothing is saved in the document, and no undo step is created.

### Starting Measure

1. In the toolbar, switch to the tab **Body**.
2. In the group **Inspect**, click **Measure**.

A hint line above the view says what you do next. The button is grey while another function is running or the engine is not ready. The hint at the button names the reason. While a sketch is open, the whole tab **Body** is grey: finish the sketch first. The **engine** is the part of HalfCube that computes the part.

### Measuring something

1. In the view, click what you want to measure. A click picks a **face**, an **edge**, a **corner**, a piece of a **sketch** (line, circle, arc, point), the **origin** with its axes and planes, or **construction geometry** (plane, axis, point and the parts of a coordinate system). If you hold **Shift** while you click, you pick the **whole body**.
2. The values of the picked thing appear at once.
3. To compare two things, click a second one. The distance and the angle between the two are added.
4. One more click starts anew: the thing you clicked is then the first one.

The first thing shows its values before you pick a second one. So you do not have to pick a second one.

**What a single thing shows:**

| Thing | Values |
|---|---|
| **Body** | Volume, mass (if the body has a material), surface area |
| **Face** | Area, boundary length; for round faces radius and diameter (for a torus radius and tube radius), plus the centre or a point on the axis; for a flat face the normal (the direction it points to), for another face the direction of its axis |
| **Edge** | Length; for circles and arcs radius and diameter, for an ellipse the semi-major and semi-minor axis; centre; for a straight edge the direction |
| **Corner**, **point** | Position (X, Y, Z in the unit of the document) |
| **Sketch line** | Length and direction |
| **Sketch circle**, **sketch arc** | Radius, diameter, circumference or arc length, centre |
| **Plane**, **straight line** | Normal or direction |

The **mass** appears only for a whole body. It is volume times the density of the material, in the mass unit of the document (see section 14.6). If the body has no material, it says “–”, and the note reads “No material assigned”. HalfCube never assumes a density. Figure 209<!--abb:messen-masse--> shows the card for a plate made of aluminium.

![Measuring a whole body: volume, mass and surface area](bilder/messen-masse.png)

**What two things show in addition:**

| Value | Meaning |
|---|---|
| **Distance** | The shortest distance between the two. Below it stand **ΔX**, **ΔY** and **ΔZ**: how far apart the two foot points are in each direction. For circles and arcs of a sketch it reads **Distance of the centres**. |
| **Angle** | The angle between the two. The **supplement** (to 180°) is added, except at 0° and 90°. |
| **Shared edge** | The length of the edge where two faces meet. |

HalfCube also draws in the view: the two **foot points** of the shortest distance with the line between them and its number, the arc of the angle and, for a single thing, the point its position refers to. The drawing always lies over the body, so you do not lose it behind it.

### Reading and passing on the result

- The values are in the unit of the document (see section 20.4). The decimal sign follows the language.
- **Copy** puts all values on the clipboard as text.
- **Pick again** clears the selection without leaving the tool.
- **Esc** clears the selection on the first press and ends the tool on the second. A **right-click** clears the selection. If nothing is picked, it does nothing.
- If the part changes while you measure, HalfCube measures again. While the rebuild runs, “Measuring …” stands instead of a number. If a picked thing no longer exists, HalfCube takes it out of the measurement and says so: “A pick is no longer there after the last change; it was taken out of the measurement.”

### How the result looks

How the tool shows its result is set in the settings, on the tab **3D view**, in the row **Measure: look** (see section 16.9). The setting applies at once.

| Look | What it looks like |
|---|---|
| **Ruler (default)** | A palette at the top right of the view. It lists the picked things with the tags **A** and **B** (their hints read “First” and “Second”), the values, notes and the buttons **Copy** and **Pick again**. |
| **Dimension line** | A narrow strip above the navigation bar. It shows the same in one line. It appears only once you have picked something. |
| **Card on a leader line** | A card beside the measured place, with a line to it. It appears after the first click and looks for free room in the view. |

The three figures show the same two picks, a face of the post and a face of the cube, 40 mm apart. Figure 210<!--abb:messen-lineal--> shows the ruler, Figure 211<!--abb:messen-bemassung--> the dimension line and Figure 212<!--abb:messen-karte--> the card.

![Measure in the look “Ruler”: palette at the top right with two picks](bilder/messen-lineal.png)

![Measure in the look “Dimension line”: the strip above the navigation bar](bilder/messen-bemassung.png)

![Measure in the look “Card on a leader line”: card beside the measured place](bilder/messen-karte.png)

### Notes of the tool

Sometimes the tool says in one sentence why a value is missing or what it means:

| Note | What it means |
|---|---|
| This is the same object twice: the distance is 0 and the angle is 0°. | You picked the same thing twice. |
| The objects touch or cross: the distance is 0. Whether bodies overlap is shown by “Find overlap”. | A distance of 0 does not say whether two bodies only touch or penetrate each other. The analysis in section 13.7 checks that. |
| The faces meet at a shared edge: the distance is 0. | The shared edge is listed below. |
| The objects are parallel: the angle is 0°, so there is no angle to draw. | |
| The objects are at a right angle to each other. | |
| Circles and arcs of a sketch are measured by their centre. | The distance is that of the centres. |
| A mesh body has no exact shape, so there is no distance for it. On its own it can be measured. | Mesh bodies are in section 9.51. |
| The distance could not be computed. The other values are right. | The geometry kernel found no distance. The other values hold. |
| This cannot be measured. Ellipses, splines, conics and text have no dimensions this tool knows. | Pick something else. |
| “…” is no longer there after the last change. / … is no longer unique after the last change: the face, edge or corner was split. | A step changed or split the thing. Pick it again. |

## 13.6 Section

The analysis **Section** cuts the **view** open at a plane and hides one side. This way you look into your part. The model stays as it is: nothing is cut. The cut faces are closed so that the body does not look hollow, and HalfCube tells you the exact size of the section area.

**To add a section:** In the menu **Analysis**, choose **Section** (see section 13.1). It starts at the plane **XZ**, at offset 0, on the whole active component.

**The properties of the section:**

| Property | Choices | Default | What it does |
|---|---|---|---|
| **Targets** | the name of the component · **All** | the component | Which bodies are cut open. A section of one component does not cut the bodies of another. |
| **Plane** | an origin plane, a construction plane, a flat face; “Freely chosen” | plane XZ | At which plane it is cut. You choose it with **Choose** in the view or in the browser. |
| **Offset** | a length, also negative | 0 | How far the cutting plane lies from the chosen plane. |
| **Hide the other side** | On · Off (checkbox) | Off | Which side disappears. The checkbox swaps the two sides. |
| **Close the cut faces** | On · Off (checkbox) | On | Whether the cut faces are drawn as closed faces. Off: you look into the body. |

**Moving the cutting plane:** If the section is selected, HalfCube draws the plane as a frame with **two arrows** in the view. Both start at the middle of the frame and move the same plane, each in its own direction:

- The **solid arrow** points to the side you can see. If you drag that way, the plane goes further into the material and more is cut away.
- The **hollow arrow** points to the hidden side. It has a continuous outline and a dashed line inside. If you drag that way, the plane goes out into empty space and more is shown.

The shape tells you what the arrow does, not the colour. If you switch **Hide the other side**, the two arrows swap their shapes.

The field with the offset is there only while you use an arrow: it appears at the tip of the arrow the pointer is on, and stays while you drag and type. The arrow you use is heavier, the other one paler. With the pointer on neither arrow you read the offset in the properties.

1. Drag an arrow. The view cuts along. The field shows the value.
2. Let go of the mouse button. HalfCube now saves the offset as **one** undo step.
3. Or type the offset into the field at the arrow tip and press Enter. The plane follows every keystroke.

Esc or a right-click while dragging puts the plane back. No step is made then. If you look exactly along the normal of the plane, the arrows have no sideways direction on the screen. They are then two circles side by side: a dot for the arrow towards you, a cross for the arrow away from you. On the hollow arrow the sign inside the circle is dashed.

Figure 213<!--abb:analyse-schnitt--> shows a section of three bodies: the cut faces are hatched, the frame of the plane carries the solid and the hollow arrow, and the field with the offset stands at the tip of the hollow arrow, which the pointer is on.

![A section with the frame of the plane, its solid and its hollow arrow, the field for the offset and the hatched cut faces](bilder/analyse-schnitt.png)

**The section area:** Under the properties there is **Section area**. It shows the exact area of the cut for every body and, with several bodies, **Together**. If the cut consists of several separate pieces, their number stands beside it. Messages: “Computing …”, “The plane meets no body.”, “Nothing to cut yet.”. If the area could not be computed, the note says: “Could not be computed. The picture of the section is still right.”

**What you should know about the section:**

- **Only one section is shown at a time.** If you show a second section or add one, HalfCube hides the first. The status bar says so: “Section 2 added · Section 1 hidden, because only one section is shown at a time”.
- **Only a real cut is hatched.** Where the plane goes through the material, the cut face is hatched. If the plane lies exactly on a face without going into the material, you see the face as it is, without hatching. As soon as the plane enters the body, the hatching appears.
- What the section hides can be neither clicked nor caught by a selection in the view.
- The section applies to all analyses. Zebra, curvature map and the others are cut open too.
- **Several views:** If you have several windows open (see section 11.1), the section applies in each. In the header of each window you can turn it off for that window and on again (**Turn the section off in this view** and **… on**).
- If the plane touches a face only from the hidden side, the area counts it, but the view does not draw it.
- Preview bodies shown by a dialog have no cut faces.

## 13.7 Find overlap

**Find overlap** shows where two bodies take up the **same space**, and how big the place is. An example is a lid that is 0.5 mm too wide for its box. The analysis only checks. Nothing is cut or moved.

**To add the analysis:** In the menu **Analysis**, choose **Find overlap** (see section 13.1). The analysis needs at least two bodies that are built. Otherwise the entry is grey, and the properties say “Checking needs at least two bodies that are built.”

**The properties:**

| Property | Choices | Default | What it does |
|---|---|---|---|
| **Targets** | **All** · **Body** | All | Which bodies are compared. With **Body** you pick at least two in the view. |
| **Also show bodies that only touch** | On · Off (checkbox) | Off | Whether the list also names bodies that only touch at a face or edge. |

**The list:** Under the settings there is **Overlaps** with the number of finds. Every row names the pair (“Lid × Box”), the **volume** of the overlap and its **extent** in X, Y and Z.

1. Click a row.
2. In the view the place appears **hatched**. A label with the volume stands beside it, with a line to the place.

Figure 214<!--abb:analyse-ueberlappung--> shows the list with the chosen pair and, in the view, the hatched place with its label.

![Find overlap: the list in the browser and the hatched place of the chosen pair](bilder/analyse-ueberlappung.png)

An overlap is not always a mistake: A press fit, for example, is meant to overlap.

Under the list it says how much was checked: “4 bodies checked · 3 pairs compared more closely”. These sections can follow:

- **Only touch:** pairs with a shared face or edge but no shared space. Visible only with the checkbox above.
- **Not checked: pairs:** The geometry kernel cannot compare these two bodies. Whether they overlap is unknown.
- **Not checked: bodies:** A mesh body from a file has no exact faces that could be cut (see section 9.51).

**Limits:** HalfCube checks at most **2000** pairs of bodies at once. If more could overlap, it says: “Too many pairs of bodies at once: … pairs could overlap, at most … are checked”. Select individual bodies then.

**Cancelled:** If the check is cancelled, for example because the engine restarts, it says “The check was cancelled. “Recompute” starts it again.” Click **Recompute**.

## 13.8 Centre of mass

The analysis **Centre of mass** puts a mark at the centre of the bodies: the point where you can balance the part. Which centre that is depends on the material:

- If **every** body has a **physical material** (see chapter 14), HalfCube shows the **centre of mass**. It computes with the density of each material. The card names the **mass**, and the inertia is given in mass units.
- If **even one body has no material**, HalfCube computes with the **same density for every body** (density 1) and shows the **centre of volume**, the middle of the volume. The analysis says so and names the bodies without a material: “Centre of volume, because without material: …”. If no body has a material, it says “… because no body has a material”.

Hidden bodies are not counted.

**To add the analysis:** In the menu **Analysis**, choose **Centre of mass** (see section 13.1). Figure 215<!--abb:analyse-schwerpunkt--> shows two bodies without a material: each has its own mark, and the card beside the mark for all together names its coordinates and the volume. Figure 216<!--abb:analyse-schwerpunkt-masse--> shows the same part with a material on all three bodies: the card is called “Centre of mass, all · 3 bodies” and also names the mass.

![Centre of mass of two bodies: a mark for each body and a card with the values for both together](bilder/analyse-schwerpunkt.png)

![Centre of mass of three bodies with a material: the card also names the mass](bilder/analyse-schwerpunkt-masse.png)

**The properties:**

| Property | Choices | Default | What it does |
|---|---|---|---|
| **Targets** | the name of the component · **All** · **Body** | the component | Which bodies are computed together. |
| **Each body on its own too** | On · Off (checkbox) | On | With several bodies: whether every body gets its own mark too. Off: only the mark for all together. |
| **Values in the view** | On · Off (checkbox) | On | Whether a card with the coordinates, the volume and, for the centre of mass, the mass stands beside the mark. |
| **Inertia and principal axes** | On · Off (checkbox) | Off | Whether the card also names the moments of inertia and the principal axes. |

**The values:** Under the settings there is **Values**. For every body and for all together it shows:

- the coordinates of the centre in the unit of the document,
- the volume,
- for the centre of mass, the **mass** in the mass unit of the document,
- with **Inertia and principal axes**: for the centre of mass the **inertia about the centre of mass** in g·mm², kg·m² or lb·in² (depending on the mass unit), otherwise the **inertia about the centre of volume, density 1**, and the **principal moments of inertia** with their axes. The **moment of inertia** says how hard it is to set a body turning about an axis. A **principal axis** is an axis the body turns about without wobbling. If two moments are equal, it says: “Two moments are equal: every axis in their plane is a principal axis.” With three equal moments: “All three moments are equal: every axis is a principal axis.”

**Copy values** puts the values on the clipboard as text.

**Bodies without values:** Under **Without mass data, not counted** stand bodies that have no centre: a mesh body without a closed surface (see section 9.51) or a body for which the engine sends no mass data.

> [!NOTE]
> The mass is that of a solid body. Voids and the infill of a print are not taken into account (see section 14.2).

## 13.9 Draft angle

The analysis **Draft angle** shows whether a part can be pulled out of its mould in one direction, for example out of an injection mould. It colours every place by its angle to the **pull direction**. A wall exactly along the pull direction has 0° and jams easily. The more draft it has, the more easily it comes loose. A negative angle means that the wall holds the part in the mould. That is an **undercut**.

**To add the analysis:** In the menu **Analysis**, choose **Draft angle** (see section 13.1). It pulls upwards at first (direction +Z).

**The properties:**

| Property | Choices | Default | What it does |
|---|---|---|---|
| **Targets** | the name of the component · **All** · **Face** | the component | As for the zebra (see section 13.2). |
| **Pull direction** | an axis, a construction axis, a straight edge, a sketch line, a plane or a flat face | the Z axis | In which direction the part comes out of the mould. You choose it with **Choose** in the view. |
| **Reverse direction** | On · Off (checkbox) | Off | Turns the pull direction round. |
| **Smallest draft** | 0° to 89° | 1° | How much draft a wall should have at least. |
| **Accuracy** | Fine · Very fine | Fine | How finely HalfCube computes the faces for the analysis. |
| **Show edges** | On · Off (checkbox) | On | Whether the edges are drawn over the colouring. |

In the view an **arrow** shows where the part is pulled out. The colour bar at the lower left has three steps: **Enough draft**, **Too little draft** and **Undercut**, with their angle ranges (“… to …”). The label names the limit: “a draft of … or more is enough”. Figure 217<!--abb:analyse-formschraege--> shows a bracket pulled upwards. The colour bar is framed in orange.

![Draft angle of a bracket with the arrow of the pull direction and the colour bar](bilder/analyse-formschraege.png)

The analysis needs exact faces. A mesh body has only triangles (see section 9.51). If you pick it as a face, HalfCube says: “This is a mesh body. This analysis needs exact faces, and a mesh has only triangles.”

## 13.10 Minimum radius

The analysis **Minimum radius** shows where a rounding is so tight that a milling cutter or a nozzle does not fit into it. Coloured is what is **rounded more tightly** than a limit you set. The engine reads the smallest radius from the face itself, on free-form faces also between the points of the display mesh. So it is more exact than the colour.

**To add the analysis:** In the menu **Analysis**, choose **Minimum radius** (see section 13.1).

**The properties:**

| Property | Choices | Default | What it does |
|---|---|---|---|
| **Targets** | the name of the component · **All** · **Face** | the component | As for the zebra. |
| **Rounding** | **Both** · **Raised** · **Hollow** | Both | Which roundings count. **Raised** roundings bulge outwards, for example a rounded edge. **Hollow** roundings curve inwards, for example a fillet in a corner. |
| **Limit** | a length, at least 0.001 mm | 10 mm | Roundings with a smaller radius are coloured. |
| **Accuracy** | Fine · Very fine | Fine | How finely the faces are computed. |
| **Show edges** | On · Off (checkbox) | On | Whether the edges are drawn over the colouring. |

Under the settings stands the **Smallest radius** with its value, the kind of rounding (“raised” or “hollow”) and a sentence whether it is tighter than the limit (“That is tighter than the limit of …” or “Nothing is tighter than the limit of …”). It also says whether it is “calculated from the face” or was “searched and refined on the free-form face between the points of the mesh”. If there is no rounding on the chosen side, it says “There is no rounding on the chosen side here.”

In the view a **ring** marks the place of the smallest radius. The button **Show place** brings it into the middle of the view. The colour bar tells **tighter** from **wide enough**. Figure 218<!--abb:analyse-mindestradius--> shows a ball, a ring and a post: only the ring has a tube radius of 6 mm, which is tighter than the limit of 10 mm, so it is coloured and carries the ring mark.

![Minimum radius: the tightly rounded ring is coloured and carries the ring mark at its smallest radius](bilder/analyse-mindestradius.png)

## 13.11 Isocurves

**Isocurves** are lines that follow the face in **two directions**, like a grid laid on it. Where the lines move together or apart, the face is squeezed or stretched there. This way you see how evenly a face runs. The lines end exactly at holes and edges, and across the seam of a closed face they continue without a gap, for example once around a cylinder.

**To add the analysis:** In the menu **Analysis**, choose **Isocurves** (see section 13.1). It stands in the menu under **Curves**.

**The properties:**

| Property | Choices | Default | What it does |
|---|---|---|---|
| **Targets** | the name of the component · **All** · **Face** | the component | As for the zebra. |
| **Lines per direction** | 1 to 100 | 10 | How many lines lie on every face in each direction. |
| **Directions** | (display only) | | Shows which colour belongs to which direction: **First** and **Second**. |

The colours and line weights of the two directions depend on the colour theme. They stand out clearly from the bodies (at least 3:1 contrast). Figure 219<!--abb:analyse-isokurven--> shows isocurves on a ball, a ring and a post.

![Isocurves in two colours on a ball, a ring and a post](bilder/analyse-isokurven.png)

If a line cannot be computed, it is missing wholly or in part. The properties say so: “One line is missing, wholly or in part, because it could not be computed. The others are right.” With several: “… lines are missing …”.

## 13.12 Environment map

The **Environment map** lets the faces **mirror a room** that stays where it is in space. Where the reflection jumps or bends, the face has a break or a dent. The picture shows objects instead of stripes and suits the overall impression of a shape. The zebra (see section 13.2) shows the same flaws with stripes.

**To add the analysis:** In the menu **Analysis**, choose **Environment map** (see section 13.1).

**The properties:**

| Property | Choices | Default | What it does |
|---|---|---|---|
| **Targets** | the name of the component · **All** · **Face** | the component | As for the zebra. |
| **Environment** | **Room** (display only) | Room | The mirrored room. It is the same room as the environment light in the graphics settings (see section 17.2). The option **Environment light** itself does not act on the environment map. |
| **Accuracy** | Fine · Very fine | Fine | How finely the faces are computed. |
| **Show edges** | On · Off (checkbox) | On | Whether the edges are drawn over the picture. |

The room is read in the first time in a session. That takes a moment. Figure 220<!--abb:analyse-umgebungskarte--> shows the same three bodies as the isocurves, now mirroring the room.

![Environment map: ball, ring and post mirror a room](bilder/analyse-umgebungskarte.png)

## 13.13 Accessibility

The analysis **Accessibility** shows which places a **straight tool** can reach from one direction, for example a milling cutter or a screwdriver. It colours **Reachable** and **Hidden**. A place is hidden if material lies in front of it: of the same body or of other **visible** bodies. Hidden bodies cover nothing.

Only **straight lines** are traced. The thickness of the tool does not count.

**To add the analysis:** In the menu **Analysis**, choose **Accessibility** (see section 13.1). It looks from above at first (direction +Z).

**The properties:**

| Property | Choices | Default | What it does |
|---|---|---|---|
| **Targets** | the name of the component · **All** · **Face** | the component | As for the zebra. |
| **Direction** | an axis, a construction axis, a straight edge, a sketch line, a plane or a flat face | the Z axis | From which direction the tool comes. You choose it with **Choose** in the view. |
| **Reverse direction** | On · Off (checkbox) | Off | Looks from the other side. |
| **Accuracy** | Fine · Very fine | Fine | How finely the faces are computed. |
| **Show edges** | On · Off (checkbox) | On | Whether the edges are drawn over the colouring. |

An **arrow** in the view shows the direction. The colour bar names in words and as a **share of the area** how much is reachable and how much is hidden (“… reachable, … hidden”). The border between the two colours lies where the straight line really ends. On flat faces it is off by at most about 0.0002 mm, on curved faces and at curved obstacles by a few hundredths of a millimetre.

Figure 221<!--abb:analyse-zugaenglichkeit--> shows the bracket from above. The roof hides the plate below it and the inner side of the wall: they are coloured **Hidden**. The colour bar is framed in orange.

![Accessibility from above: reachable and hidden places, the arrow of the direction and the colour bar](bilder/analyse-zugaenglichkeit.png)

The first computation can take a few seconds for parts with very many holes. Reversing the direction is much faster afterwards.

## 13.14 Mesh face groups

The analysis **Mesh face groups** colours the faces of a **mesh body** (see section 9.51). A mesh body is made of triangles. HalfCube joins triangles with no **crease** between them into a **group** and gives each group a colour and a number. Smooth transitions do not separate. Other bodies stay as they are.

**To add the analysis:** In the menu **Analysis**, choose **Mesh face groups** (see section 13.1). There has to be a mesh body. Otherwise it says: “There is no mesh body. Import an STL or OBJ file first.”

**The properties:**

| Property | Choices | Default | What it does |
|---|---|---|---|
| **Targets** | the name of the component · **All** · **Body** | the component | Which mesh bodies are coloured. Other bodies of the target stay uncoloured. If you pick a body that is no mesh body, it says: “That is no mesh body. Only mesh bodies have face groups.” |
| **Crease angle** | 0° to 180° | 30° | If two triangles meet at a larger angle, they belong to different groups. |

The list **Groups** names for every group its number in the group colour, with several mesh bodies the body, and the **area** of the group. With very many groups it shows the largest (“200 largest of …”). In the view the largest 100 groups carry their number. Figure 222<!--abb:analyse-netzgruppen--> shows two mesh bodies: the box has one group for each of its six faces, the smooth side of the roller is one group.

![Mesh face groups: every group has its own colour and carries its number](bilder/analyse-netzgruppen.png)

Very large meshes show less detail: Above 1.5 million triangles the view draws no triangle lines.

# 14 Material, appearance, bill of materials and export

In this chapter you tell HalfCube **what** a body is made of and **how it looks**. From that HalfCube works out its **mass**, lists all bodies in a **bill of materials** and passes this list on as a table.

## 14.1 The essentials

**Your goal:** You want to know how heavy your part will be, or you want to show bodies in colour and with a metallic shine.

HalfCube keeps two things apart that are often mixed up:

- The **physical material** says what substance a body is made of, for example PLA or aluminium. It has a **density**: how heavy a cube of one cubic centimetre is. From density and volume HalfCube works out the mass.
- The **appearance** says how a body looks: its colour, how metallic it looks, how rough the surface is and whether a **pattern** lies on it (a picture that repeats, for example wood grain). The appearance changes neither the mass nor the shape.

A material can bring a matching appearance with it. If you assign a material from the library, the body gets both.

The four tools of this chapter are in the tab **Body**, in the group **Modify**. They have no button of their own. You find them in the **group menu**, the small arrow under the name of the group (see section 3.3). Figure 223<!--abb:material-menue--> shows the end of the menu with the four entries.

![The end of the group menu “Modify” with the four entries for material and appearance](bilder/material-menue.png)

| Entry | What it does | Section |
|---|---|---|
| **Physical material** | Sets what substance bodies are made of and shows their mass. | 14.2 |
| **Appearance** | Sets colour, pattern and shine of bodies, components or single faces. | 14.4 |
| **Materials** | Opens the window “Manage materials”: look at, create and change the appearances and materials of the document. | 14.5 |
| **Bill of materials** | Lists all bodies with material, volume and mass. | 14.7 |

**This holds for all four:**

- They change only the document. They are **no timeline step**, and the part is not recomputed.
- Every confirmed change is **one** step for **Undo** (Ctrl+Z). With **Esc** or **Cancel** you close a window without changing anything.
- While one of these windows is open, the other tools are grey. The tip on the tool reads: “A dialog is open. Confirm or close it first.” **Undo** also waits until you close the window.
- A **component** (see section 3.1) as the target applies to all its bodies.
- Press the **Space bar** to open **Physical material** or **Appearance** again right after you used it.

## 14.2 Assigning a physical material

**Your goal:** You want HalfCube to know the mass of a body.

1. In the toolbar, switch to the tab **Body**.
2. In the group **Modify**, open the group menu and choose **Physical material**.
3. In the view or in the browser, choose the body or the component. The field **Bodies** shows the name. **Clear** takes the choice back. You may also choose while the dialog is open: HalfCube reads the selection continuously. If you had already chosen something, it is in the field at once.
4. At **List**, choose the list you want to take the material from: **In the document** (materials your document already has) or **Library** (the supplied materials from section 14.3). If your document has no material yet, HalfCube starts with **Library**.
5. If you like, look for a material in the field **Search**. Figure 224<!--abb:material-liste--> shows the opened list.
6. Open the list **Material** and choose an entry. In the list **In the document** there is also **No material** at the top: with it you take the material off a body again.
7. Check **Density** and **Mass**. Figure 225<!--abb:material-dialog--> shows the dialog for a plate made of aluminium.
8. Confirm with **OK**.

![The list “Material” in the dialog “Physical material”](bilder/material-liste.png)

![The dialog “Physical material” with density and mass of a plate made of aluminium](bilder/material-dialog.png)

**The fields:**

| Field | What it shows or does |
|---|---|
| **Bodies** | The chosen bodies or components. |
| **List** | **In the document** or **Library**. |
| **Search** | Filters the list by name. |
| **Material** | The material you assign. |
| **Density** | The density of the material in grams per cubic centimetre (g/cm³). You can only read it here. You can change it in the window “Manage materials” (see section 14.5). |
| **Mass** | Volume times density, in the mass unit of the document (see section 14.6). For several bodies, the sum. |

> [!NOTE]
> The mass is the mass of a **solid body**. A printed part with infill weighs less. HalfCube does not count voids or the infill of a print.

**When there is no mass:** Without a material HalfCube shows “–”. It **never** assumes a density. The same holds for a body without a volume (for example a mesh body without a closed surface). If the chosen bodies have different materials, the dialog says so. The material you choose now then applies to all of them.

**When you assign a material from the library,** HalfCube copies it into the document together with its appearance. Your document therefore works out the same without the library. If you assigned the same library material before and did not change it, HalfCube uses the copy that is already there.

## 14.3 The material library

The library brings 20 materials. Each has a density and a statement of its source. The densities come from manufacturers’ data sheets, the appearances from the freely usable collection Physically Based (CC0). You see the source of an entry in the window “Manage materials” (see section 14.5).

| Group | Materials (density in g/cm³) |
|---|---|
| Plastics for 3D printing | PLA (1.24), PETG (1.27), ABS (1.05), ASA (1.07), TPU 95A (1.25), PA11 (nylon) (1.02), PC (blend) (1.22), PMMA (acrylic) (1.19), PP (homopolymer) (0.905) |
| Aluminium | Aluminium 6061-T6 (2.7), Aluminium 6082-T6 (2.7) |
| Steel | Stainless steel 1.4301 (304) (7.9), Stainless steel 1.4404 (316L) (8), Structural steel S235JR (7.85) |
| Other metals | Copper CW004A (8.92), Brass CW614N (8.47), Titanium grade 2 (4.51), Zinc (titanium zinc) (7.2) |
| Other | Glass (soda-lime) (2.5), European beech, 12-15 % moisture (0.72) |

The values are guide values for a solid material. The real density of your material can differ, for example with another manufacturer. In that case you create an **own material** (see section 14.5).

The library also brings 17 plain appearances, and HalfCube has 36 surfaces with a pattern (see section 14.4). The library itself cannot be changed. But you can copy every entry into the document and change the copy.

## 14.4 Setting an appearance

**Your goal:** You want a body to appear in a certain colour, with a metallic shine or with a pattern such as wood, leather or concrete.

You choose an **appearance** as a **tile**: a small field with a ball that shows the look, and the name below it. Where the tiles are depends on the workspace:

- In **Design** a window with **OK** and **Cancel** opens.
- In **Render** the tiles stand to the right of the model, and every choice counts at once.

The **transparency** is not part of it. You set it as before (see section 9.13).

### In Design

1. In the group menu **Modify**, open the entry **Appearance**.
2. Choose bodies or components in the view or in the browser. Holding Ctrl or Shift in the browser adds more or takes them away again.
3. Click a tile. The model shows your choice at once. Figure 226<!--abb:darstellung-dialog--> shows the window.
4. If you like, adjust the pattern (see below).
5. Confirm with **OK**. Only now does the document change. With **Cancel** or **Esc** everything stays as it was.

When needed, a short message stands at the bottom of the window, for example “Pick a body or faces first.”

![The window “Appearance”](bilder/darstellung-dialog.png)

### In Render, beside the model

1. Switch to **Render** (see section 9.62).
2. At the top right, click the tab **Appearance**.
3. Click a body in the model or in the browser. Its name appears above the tiles. To choose several bodies, hold Ctrl or Shift in the browser. Clicking the same body that way again takes it away.
4. If you want only one face, click that face once more. Hold Shift or Ctrl to add more faces. If you chose the body in the browser before, it is chosen already: then even the first click on it takes the face.
5. Click a tile. The choice counts at once.

If you do not like it, take it back with **Undo** (Ctrl+Z). While nothing is chosen, **Click a part** stands above the tiles. Figure 227<!--abb:rendern-erscheinungsbild--> shows the panel.

![Appearance beside the model](bilder/rendern-erscheinungsbild.png)

1. The tab **Appearance**.
2. What is chosen.
3. **Search**, **Kind** and the switch **On this PC** / **From the net**, with the tiles below.
4. The section **Pattern**.

### Finding the right tile

| What you see | What it is for |
|---|---|
| **Search** | Finds an appearance by name or material, for example “oak”. |
| **Kind** | Shows one group only: **Wood**, **Leather and fabric**, **Metal**, **Stone and concrete** or **Others**. At the start it says **All kinds**. |
| **In the project** | Everything your project already uses. You see this section only with **All kinds**. |
| **None of its own** | Takes the appearance of its own away. A body then looks like its material again, otherwise it has the colour of the colour theme. A face follows its body again. |
| **Own picture…** | Uses a picture from your computer as the pattern. |

HalfCube brings 36 surfaces with a pattern:

| Kind | Surfaces with a pattern |
|---|---|
| **Wood** | Oak natural, light, smoked and black, walnut, rosewood, plywood |
| **Leather and fabric** | Leather in cognac, dark brown, black and white, wool fabric in grey, blue and anthracite, linen natural and sage green, corduroy sand and rust |
| **Metal** | Brushed stainless steel, aluminium, black metal and brass, bead-blasted aluminium, knurled steel |
| **Stone and concrete** | Concrete light and dark, white plaster, light terrazzo, white and black marble |
| **Others** | Carbon fibre glossy and matt, textured plastic black and light grey, cork, perforated rubber |

The same groups also hold the plain appearances of the library.

A surface you use is copied into your project together with its pictures. So the project looks the same on every computer.

### Surfaces from the net

If you want, HalfCube fetches more surfaces from **Poly Haven** (polyhaven.com), a collection on the internet. The pictures there are **CC0**: you may use them free of charge and for anything. Poly Haven is not part of HalfCube.

Below the search is a switch with **On this PC** and **From the net**. It is in the Design window and beside the model in Render.

1. Choose the body or the face.
2. Click **From the net**.
3. Type what you are looking for, for example “oak”, into the field **Search**. You can also choose only a **Kind**, or leave both empty to browse.
4. Click the button **Search Poly Haven for “…”** or, if you typed nothing, **Browse Poly Haven**. Only this click goes to the internet. The **Enter** key in the search field does not.
5. Click a ball. HalfCube loads the surface and puts it on the part.

Below each ball are its name and the size of the download in **MB** (megabytes). The names are English. You can also search in German: HalfCube translates common words itself, on your computer. Without a search word the surfaces that are loaded often come first. **Show more** fetches more.

- **In Render** the choice applies at once, to the part that was chosen when you clicked. Take it back with **Undo** (Ctrl+Z).
- **In the Design window** you first see only a preview. The document changes with **OK**.
- **Cancel:** While it loads, the ball shows a bar and an **X** at the top right. Click it, press **Esc** in the list, or click another surface. You stop a search with **Cancel**.

HalfCube takes over colour, roughness and relief (the hollows). How **metallic** the surface is becomes **one** value for the whole surface: places with and without metal are not shown apart. The pattern has its **real size** at once, as wide as in reality. You can change it like any size, and **Reset** puts it back to the real size. Very large shots, wider than 10 metres, are not shown.

A loaded surface then stands in your project and under **In the project**, and its find is marked **in the project**. You no longer need the internet for it, not even on another computer. After a restart the find is no longer marked: if you click it there, HalfCube downloads it again. Under **In the project** it works without a download. Each one counts, with its pictures, towards the limits below.

> [!NOTE]
> When you search and load, Poly Haven sees the internet address of your connection and the name and version of the program, and also which surfaces are requested. Your search words stay on your computer. HalfCube requests something only when you click the search button, **Show more** or a surface.

Figure 228<!--abb:rendern-netz--> shows the view **From the net** with finds.

![Surfaces from the net](bilder/rendern-netz.png)

1. The switch set to **From the net**.
2. The line above the finds says what you see.
3. The loaded surface, marked **in the project**.
4. The **Size** in the section **Pattern**, here the real size.

The demo in the browser has no **From the net**.

### Taking surfaces out of the project

In Render you can remove your own and loaded surfaces under **In the project** that no part uses any more. Their tile then has a **bin**.

1. Click the bin. Or choose the tile with the keyboard and press **Del**.
2. If you change your mind: **Undo** (Ctrl+Z) brings it back.

Surfaces that a part or a material uses have no bin. The Design window has none; there you delete in the window **Manage materials** (see section 14.5).

### Adjusting the pattern

Below the tiles is the section **Pattern**. For a surface without a pattern it is grey.

| Slider | What it does |
|---|---|
| **Size** | How wide the pattern is on the part until it repeats, in the unit of the document (for example millimetres). |
| **Rotation** | Turns the pattern, in degrees. |
| **Strength** | How clearly the colour and the dents of the pattern show. At 0 % only a smooth colour is left. |

When you point at a slider or at **No edges**, a short explanation appears at the top, in the line **Pattern**.

You can drag each slider, or type the number beside it and confirm with **Enter**. If a value is not possible, HalfCube names the allowed range at the top of the section.

- **No edges:** Tick this box if you can see where the picture repeats. HalfCube then blends its borders into each other.
- **Reset:** Sets the pattern back to how it was at the start. The button appears as soon as you have changed something.

If several bodies with different values are chosen, the slider says **different**. A value you set then counts for all of them. Other parts with the same appearance that you did not choose stay as they are.

**Right on the part (in Render only):** While the tab **Appearance** is open, a frame lies on the chosen part. It shows how large the pattern is. Figure 229<!--abb:rendern-muster-rahmen--> shows the frame.

![The frame for the pattern on the part](bilder/rendern-muster-rahmen.png)

1. **Size:** Drag the small square at the corner of the frame. Or click the number below the frame, type the value and press **Enter**.
2. **Rotation:** Drag the round knob above the frame. It snaps lightly in steps of 45 degrees.
3. **Cancel:** Press **Esc** while dragging.

If the pattern is very fine, the box frames several repeats. If it is very large for the part, it frames only a part of one. Beside the number it then says, for example, **4 ×** or **1/2 ×**. Where the frame reaches past the part, it is pale and dashed.

### Your own picture as a pattern

1. Choose the body or the face.
2. Under **In the project**, click **Own picture…**.
3. Choose a picture in **PNG** or **JPG** format and click **Open**.
4. Set **Size** and **Rotation**. At the start the pattern is 100 millimetres wide.

The picture is named like the file. It is **stored in the project**, so you no longer need the file on your computer for it. HalfCube keeps only the picture itself and its **colour profile** (the note on how the colours are meant). Place, time, camera data and everything else that a camera or a program writes beside it are not stored. A photo that the camera stored turned or mirrored is put the right way round when HalfCube takes it over. An animated PNG becomes a still picture. Transparent places become white.

The limits:

- A picture file may be at most 16 MiB (about 16.8 megabytes) and at most 4096 pixels wide or high.
- A project holds at most 256 different pictures on surfaces, together at most 128 MiB and about 134 million pixels.

### Letting a part glow

You have built a lamp yourself, a floor lamp for example, and want it to give light. You do that by letting a part or single faces of it **glow**. This works **in Render**, beside the model.

1. Switch to **Render** and click the tab **Appearance**.
2. Choose what shall glow: a body (the light bulb) or, with a second click, a single face (the inner side of a shade). Choose many parts in the browser with Ctrl or Shift held down, or with a click on a **selection set**.
3. Tick **Glows**. The sliders appear below.

| What you see | What it does |
|---|---|
| **Brightness** | From **darker** to **brighter**, 0.5 to 100. At the start 50. |
| **Light colour: White** | The slider **Shade of white** goes from **warm** (1,900 K) to **cold** (6,500 K). At the start 2,700 K, like a warm lamp at home. |
| **Light colour: Colour** | **Hue** and **Saturation** give any colour. Below them stand red, orange, green, turquoise, blue and violet to click. |

While you drag you see the change at once. Every finished change is one step for **Undo**.

**Many parts at once** (the diodes of an LED strip, for example): the check box and the sliders count for all chosen parts, in one step. Where the values differ it says **mixed**. If you change only the brightness, every part keeps its colour. If you change the colour, it counts for all. Every body of a pattern can have a colour of its own. A component that stands several times in the assembly looks the same in every place.

**In the picture:** only the rendered picture shows how the light falls on the surroundings. In the 3D view the part itself is bright but lights nothing. Small glowing parts that lie close together (a bulb, the diodes of a strip) count as one lamp, so that a small lamp lights its surroundings visibly too.

**Good to know:**

- While a part glows it is **not glass**. Light from a part **inside** a glass globe gets through the glass.
- If the part is in a group with a **Gradient** (see below), **The colour comes from the gradient of the group.** stands there instead of the **Light colour**. **Brightness** and **Glows** stay. If you also choose glowing parts without a gradient, the **Light colour** is back.
- If you then choose a tile or **None of its own**, the part stops glowing.
- A **part from a file** keeps its look. You change it in its file.
- Older versions of HalfCube cannot open a project with glowing parts.

### Placing lamps

**Your goal:** you want to put light into your model, for example a lamp under a shelf board. You do not need to build a part for it. A **light** is a source of light that you set on a part. It changes nothing about the shape, and in the picture you do not see it, only what it lights.

| Kind | How it shines | Where you click |
|---|---|---|
| **Spotlight** | A cone of light you aim | on a face |
| **Bulb** | In every direction | on a face |
| **Light panel** | Soft light from a rectangle that you aim | on a face |
| **LED strip** | Along an edge | on an edge |

1. Switch to **Render** and stay in the tab **Light**. Below the moods is the section **Lights**.
2. Click **Light** and choose a kind (Figure 230<!--abb:rendern-leuchten-menue-->).
3. Move over the model. The light already shows where it would sit.
4. Click the place. Done. **Esc** or the right mouse button cancels.

![Adding a light](bilder/rendern-leuchten-menue.png)

1. The button **Light** with the four kinds.

**A part that occurs several times:** if a part stands in several places, the check box **Only at this place** appears above the model. Without the tick the light goes to every place of that part. With the tick it goes only to the place you click.

### Aiming and moving lamps

After you place a **spotlight** or a **light panel**, a **ring** appears. It shows where the light points (Figure 231<!--abb:rendern-leuchten-ring-->).

1. Drag the ring with the mouse to where the light shall point.
2. Let go. If the ring lies on a part, the light follows that part, even when you move it later. Beside the model it stays as a fixed point in the air.

![A spotlight with its ring](bilder/rendern-leuchten-ring.png)

1. The symbol of the light.
2. The **ring**: the light points there.

- **Straight again:** open the menu of the light in the list with the right mouse button and choose **Shine straight ahead again**.
- **To another place:** drag the symbol of the light onto another face or edge. Or choose the light, click **Place again** and then the new place.
- **Cancel:** press **Esc** while dragging.

If the part of the light occurs several times and the target lies outside of it, the target does not follow the part you clicked. HalfCube says so in the status bar.

### The list “Lights” and the values

The list holds all lights, and also the parts and faces that glow themselves (**glows itself** or **one face glows**). Under a light stands **sits on:** and the name of the part.

1. Click a row (or the symbol of the light on the model). Its values unfold below (Figure 232<!--abb:rendern-leuchten-liste-->).
2. Set the values. Every finished change is one step for **Undo**.

![The list with the values of a spotlight](bilder/rendern-leuchten-liste.png)

1. Add a **Light**.
2. The check box switches on and off.
3. **Brightness**.
4. **Light cone** of a spotlight.
5. **Place again**.

| Value | For | Meaning and range |
|---|---|---|
| **Brightness** | all | from **darker** to **brighter**, 0.5 to 100, at the start 50 |
| **Light colour** | all | **White** with **Shade of white** from warm (1,900 K) to cold (6,500 K), at the start 2,700 K, or **Colour** with **Hue** and **Saturation** |
| **Light cone** | Spotlight | how wide the cone is, 5° to 170°, at the start 45° |
| **Diameter** | Bulb | the larger, the softer the shadows |
| **Width**, **Height**, **Rotation** | Light panel | size of the rectangle and how it is turned (−360° to 360°) |
| **Distance** | Spotlight, bulb, light panel | how far it hangs in front of the face |

Lengths are in the unit of the document, for example millimetres. The sizes at the start fit the size of your model. If a typed number does not fit, HalfCube names the allowed range.

**Switching on and off:** tick or untick the box in front of the row. The browser on the left has the folder **Lights** with an **eye** for each light. A double-click there opens Render.

**Renaming and removing:** choose the light and press **F2** or **Delete**. Both are also in the menu (right mouse button or the three dots at the end of the row) and in the browser.

**If the part is gone:** if you delete the part, face or edge a light sat on, the light stays in the list. It gets a warning sign, says for example **Its part is gone** and gives no light. Choose it and click **Place again** or **Remove**. **Undo** brings back the part and the light together. If a body is only hidden, the lights on it are off too.

**Parts from files:** lights from a **part from a file** show a lock. You can change them only in their file. You may still put them into a group and so switch them or make them darker or brighter.

**Copies:** the lights of a part also shine on the copies that **Pattern** or **Mirror** make as new bodies, each at the same place of its copy. In the list it stays **one** light: what you set on it holds for all. Glowing bodies glow as copies too. Single glowing faces are not taken along. If you copy with **Move** or **Align**, the lights come along.

**Good to know:**

- Lights are saved with the project. In the exploded view, in animations and in films they move with their part.
- A project holds at most 200 lights.
- Older versions of HalfCube cannot open a project with lights.
- If HalfCube reports **That did not work with the lights** (HC-LAMP-001), nothing was changed. Try again.

### What the view shows and what the picture shows

The 3D view shows the light only roughly:

- Lights cast **no shadows** there.
- Lights throw **no light on the floor** there.
- It shows at most 32 lights at a time. An LED strip counts several times. If there are more, only the brightest shine, and HalfCube says so below the list.

The **rendered picture** works out all lights, with shadows and reflections. The demo in the browser has no rendering and therefore no list of lights.

### Light groups

With a **group** you switch and dim several lights together, for example all lights in the kitchen.

1. Choose several rows in the list: one by one with **Ctrl** held down, a range with **Shift**, all with **Ctrl+A**.
2. Click **Make a group** at the top.
3. Type a name and press **Enter**.

The group stands at the top of the list. The arrow unfolds and folds it (Figure 233<!--abb:rendern-leuchten-gruppe-->).

![A group of twelve small lights](bilder/rendern-leuchten-gruppe.png)

1. The check box of the group switches all of them.
2. **Group brightness**.
3. **Colour of the group**: **None** or **Gradient** (see below). In the picture the gradient is chosen.

- **Group brightness** is a factor: 1 % to 400 %, at the start 100 %. Every light keeps its own brightness.
- **Give all of them this colour** is there while **None** is chosen under **Colour of the group**. It sets the same colour for every light of the group as its own: **White** or **Colour**.
- **Switching off:** the box of the group switches all of them off. The boxes of the single lights stay as they are.
- A light is in one group at most.
- The menu of a row also has **Put into a group** and **Take out of the group**.
- **Dissolve group** (menu of the group) removes only the group. The lights stay.
- Lights from files keep their colour when you colour the group. HalfCube says how many there are.
- A project holds at most 100 groups.

### Colour gradient

With a **gradient** every light of a group gets a colour of its own between the colours you choose. The picture stands still: nothing runs or blinks.

1. Click the group in the list.
2. Under **Colour of the group**, click **Gradient**.
3. Choose the colours under **Colours of the gradient**. There are at least 2 and at most 6. The order in which you click them is the order in the gradient. Orange, violet and blue are chosen at the start.
4. If the gradient shall run the other way round, click **Reverse**.

- HalfCube finds the row by itself: it starts at one end and always goes to the nearest light. If at least 6 lights form a closed ring, the gradient closes all the way round too.
- The 3D view, the rendered picture and the film show the same colours.
- The lights keep their own colours stored. With **None** they are back.
- The brightness of the lights and of the group works as usual. Switched-off and hidden lights keep their place in the gradient, so the others do not change their colour.
- Lights from files also get the colour of the gradient in your group. Their file stays as it is.
- A glowing body of a part that is inserted several times has the same colour at all places: that of its first place. Lamps and their copies from **Pattern** and **Mirror** get a colour of their own at every place.
- An **LED strip** counts as one light and has one colour.

### Building an LED strip from single small lights

The **LED strip** has one colour. If each small light shall have a colour of its own, build the strip from small bodies:

1. In **Design**, draw a small light, for example a flat box, as a body of its own.
2. Make a row of it with **Pattern**. Choose **Bodies** for what is copied, and **New body** under **Result** (see section 9.24).
3. Switch to **Render**, tab **Appearance**. Choose all small lights in the browser and tick **Glows**.
4. Choose single ones and set their colour under **Light colour**.
5. Switch to the tab **Light**, choose all small lights in the list and click **Make a group**.

Now you switch and dim the whole strip with one click. For a gradient you can leave out step 4: choose **Gradient** at the group.

### View and finished picture

The view and the rendered picture show the same pattern in the same place. Shadows and reflections can turn out softer or darker in the rendered picture. On very large faces you can see that a pattern repeats. A larger **Size** helps then.

Exporting and 3D printing take one colour per body with them, not the pattern.

> [!NOTE]
> Older versions of HalfCube cannot open a project with patterns. They report that the file comes from a newer version.

**Single faces only:** In the Design window you can also choose single **faces**. The first row is then called **Faces** and shows, for example, “1 face · Cube”. Figure 234<!--abb:darstellung-flaeche--> shows a black top face. HalfCube remembers faces by their name. If a face no longer exists after a change to the part, HalfCube does not guess which one was meant.

![The appearance applies only to the chosen face of the cube](bilder/darstellung-flaeche.png)

**What counts when several statements meet:** HalfCube takes the first one it finds:

1. the appearance of the **face**,
2. the appearance of the **body**,
3. the appearance of its **material**,
4. the colour of the **colour theme**.

A body with an appearance looks the same in all colour themes, light and dark. **Selection**, **hover**, **analyses**, **transparency** and the pale display of **inactive components** lie over the appearance. Selection and hover draw their lines with a narrow black or white rim, depending on the colour of the body. The tint of a chosen face adapts too: on a light or metallic body it is stronger, on a dark one it stays soft. This keeps selection and hover easy to see on every colour.

> [!NOTE]
> Metallic appearances mirror a fixed, artificially made environment that looks the same in every document. It does not depend on the environment you choose for reflections in the graphics options (see chapter 17). Bodies without an appearance are not affected by it.

**Glass and acrylic:** The appearances **Glass** and **Clear acrylic** of the library are clear by themselves. You need not set any transparency. This is how you recognise them:

- If you look straight at a pane, you see through it almost freely. If you look at it at a flat angle, it mirrors clearly more. What lies behind it always stays in sight.
- Bright bands of light move over the pane and around rounded corners when you turn the view.
- The cut edges of glass are greenish and darker, those of acrylic bright and clear.
- Only a light shadow falls on the ground. Under tinted or matt glass it is darker.

The material **PMMA (acrylic)** brings the appearance **Clear acrylic** with it. If your document already has an older copy of this material, the copy keeps the look it had.

- **Tinted glass:** Copy **Glass** into the document and change the **base colour** of the copy. With the transparency you make it clearer still.
- **Frosted glass:** Copy **Glass** into the document and set the **roughness** of the copy to 60 % or more. The pane becomes matt and milky. What lies behind it is covered, but not blurred.
- **Own glass:** An appearance of your own becomes glass too when it is smooth and not metallic and the body is transparent (see section 9.13). If the body has a material with a density below 1.8 g/cm³, HalfCube shows the bright edges of acrylic, otherwise the greenish ones of glass.

The balls in the lists, in the preview and in the browser show glass as glass too. On the graphics level **Standard** glass mirrors a little more simply.

## 14.5 Managing materials

**Your goal:** You want to create an own colour or an own material, change a library entry or tidy up.

1. In the group menu **Modify**, open the entry **Materials**. The window is called **Manage materials**.
2. At the top, choose the tab **Appearance** or **Physical**.
3. Narrow down the list: with the filter **All**, **In document**, **Library** or **Own** and with the search.
4. On the left, choose an entry. On the right are its values.
5. Close the window with the red cross at the top right.

The list has two groups: **In document** (what your document contains) and **Library** (what HalfCube brings). Figure 235<!--abb:verwalten-darstellung--> shows the tab **Appearance** with a library entry, Figure 236<!--abb:verwalten-physisch--> the tab **Physical** with an own material.

![The window “Manage materials”, tab “Appearance”, with an entry of the library](bilder/verwalten-darstellung.png)

![The window “Manage materials”, tab “Physical”, with a new own material](bilder/verwalten-physisch.png)

**The buttons under the list:**

| Button | What it does |
|---|---|
| **Add** | Creates a new entry in the document. A new appearance is grey (#8A9099) with metallic 0 % and roughness 50 %, is called “New appearance” and can be changed at once. A new material is called “New material” and has the density 1 g/cm³. |
| **Copy** | Copies the chosen entry into the document. The copy can be changed. |
| **Delete** | Deletes the chosen entry from the document. HalfCube asks first and says how many bodies use the entry. Those bodies then get the appearance of their material, otherwise the colour of the theme, or they have no material any more. **Undo** brings the entry back. Library entries cannot be deleted, only copied. |

**The values of an appearance:**

| Value | Meaning |
|---|---|
| **Base colour** | The colour of the body as a hex value (a way of writing colours), for example #4A7FB5. |
| **Metallic** | 0 to 100 %. At 0 % the body looks like plastic, at 100 % like bare metal. |
| **Roughness** | 0 to 100 %. With small values the surface mirrors sharply, with large ones it looks matt. |

**Changing an appearance:** On the right are two large balls (**Light** and **Dark**), the **Name**, the colour picker and the sliders. The colour picker has **Hue**, **Saturation**, **Brightness** and the **Hex** value. With **Metallic** and **Roughness** you set the surface. Library entries only show their values. Copy them first. For a pattern with a colour picture of its own (for example wood or your own picture), the colour picker only shows an effect when the **Strength** of the pattern is below 100 %.

**Changing a material:** On the right are **Name**, **Density**, **Source** and **Use** (how many bodies are made of it).

**Rules for names and values:**

- A name may have at most 200 characters. It must be unique within its kind (appearances or materials).
- The density must be more than 0 and may be at most 25 g/cm³. If you type a wrong value, the field names the reason, for example “Too big: … at most 25 g/cm³ is allowed”.
- A document holds up to 4096 appearances and up to 4096 materials.

Every finished change is one step for **Undo**. If the density or the appearance of an entry changes, all bodies that use it change. HalfCube works out the mass again.

## 14.6 Colour dot, context menu, mass unit and inheriting

**The colour dot in the browser.** If a body has an appearance, a small dot in that appearance stands before its name. Figure 237<!--abb:baum-farbpunkte--> shows three bodies: a plate made of aluminium, a cube and a pin made of brass. Point at the row: the tip names the material with its density, the appearance and the transparency.

![The browser with colour dots before the body names and the row “Mass unit”](bilder/baum-farbpunkte.png)

**The context menu.** A right-click on a body or a component, in the browser or in the view, opens the menu. It now has the entries **Physical material…** and **Appearance…**. They open the same as the entries in the group menu. Figure 238<!--abb:kontextmenue-koerper--> shows the menu.

![The context menu of a body with “Physical material…” and “Appearance…”](bilder/kontextmenue-koerper.png)

**The mass unit.** HalfCube shows masses in the **mass unit** of the document. It is in the browser under **Document settings**, in the row **Mass unit** below the row **Units**. Figure 239<!--abb:baum-masseneinheit--> shows the opened list.

1. In the **Browser** on the left, open the entry **Document settings** if it is closed.
2. In the row **Mass unit**, click the selection field.
3. Choose **Gram** (g), **Kilogram** (kg) or **Pound** (lb). New documents start with gram.

![The mass unit of the document in the browser](bilder/baum-masseneinheit.png)

The unit applies to the mass in the dialog **Physical material**, in the **bill of materials** and its table, when **measuring** and in the **centre of mass** (see sections 13.5 and 13.8). The inertia in the centre of mass is given in g·mm², kg·m² or lb·in², depending on the mass unit. The change is one step for **Undo**, it counts as a change of the document and is saved with it. When collapsed, the node **Document settings** shows both units as small short forms.

**New bodies inherit.** When a body is made from another one, it takes over that body’s material and appearance. This holds for **Pattern** and **Mirror** when they create new bodies, for **Move/Copy** and **Align** with a copy and for **Split body**. A new body does not inherit the appearance of single faces. Existing bodies keep their values.

## 14.7 Bill of materials

**Your goal:** You want to see all bodies of your part with material, volume and mass at a glance.

1. In the group menu **Modify**, open the entry **Bill of materials**.
2. Read the table. Figure 240<!--abb:stueckliste--> shows it for three bodies.
3. Close the window with **Close**.

![The bill of materials with three bodies, one of them hidden](bilder/stueckliste.png)

**The columns:**

| Column | Content |
|---|---|
| **No.** | The running number in the order of the document. |
| **Component** | The component the body belongs to. |
| **Body** | The name of the body. Hidden bodies carry the tag **hidden**. |
| **Qty.** | The quantity. If a part is inserted at several places (see section 9.52), its bodies are listed once, with the number of its places; volume and mass are then those of all of them together. Otherwise it is 1: HalfCube does not merge bodies that look alike. |
| **Material** | The material. Without a material it says **no material**. |
| **Density [g/cm³]** | The density of the material. |
| **Volume [cm³]** | The volume of the body. |
| **Mass** | Volume times density, in the mass unit of the document, for example **Mass [g]**. |

The list shows all bodies of the part, hidden ones too. A body that a step has taken out of the result is not in it. If your document has more than one component (see section 9.52), each component has a row of its own above its bodies, in the order of the browser. Components inside another one are indented. The row shows the total of the mass. If the component holds others, it is called **Total in all** and includes everything in them. Under the table is the **total** of the mass of all bodies.

**Using it:**

- A click on a **column head** sorts the table. A second click turns the order round.
- A click on a **row** marks it.
- A **double-click** on a row (or Enter) picks the body in the view and in the browser and closes the window.
- **Export…** opens the export with the bill of materials as a table (see section 14.8).

**When a total is missing:** If even one body has no material or no volume, the total stays empty. HalfCube says how many bodies are missing. This way an incomplete total never reads like a complete one. Figure 241<!--abb:stueckliste-ohne-material--> shows the list where the hidden pin has no material. “1 body without material” stands in the total row.

![The bill of materials without a total because one body has no material](bilder/stueckliste-ohne-material.png)

> [!NOTE]
> The mass is that of a solid body. Voids and the infill of a print are not taken into account. This is also written under the table.

## 14.8 Exporting

**Your goal:** You want to pass your bodies on to a slicer or another CAD program, the curves of a sketch to a laser or milling program, or the bill of materials to a spreadsheet.

**Export** writes data of your document into a file outside HalfCube. The document does not change. There is one dialog for all formats.

**The formats:**

| Format | Ending | What is in the file | What for |
|---|---|---|---|
| **3MF** | `.3mf` | The bodies as a triangle mesh, one object per body with name and colour, the components as objects put together from them, with names | 3D printing; modern slicers read names and colours |
| **STL** | `.stl` | The bodies as a triangle mesh in one file, without names and colours (binary STL) | 3D printing; every slicer reads it |
| **OBJ** | `.obj` | The bodies as a triangle mesh, one object per body with its name, the components as groups, without colours | Graphics and rendering programs |
| **STEP** | `.step` | The exact bodies with names and colours, the components as assemblies inside each other (STEP AP242) | Other CAD programs; curved faces stay exact |
| **IGES** | `.igs` | The exact faces of the bodies with names and colours (IGES 5.3) | Older CAD programs that do not read STEP |
| **DXF (sketch)** | `.dxf` | The curves of one sketch (DXF R12) | Laser cutting, milling, 2D drawing programs |
| **Bill of materials (CSV)** | `.csv` | The table of the bill of materials | Excel and other spreadsheet programs |

A **triangle mesh** describes the surface of a body by many small triangles. Curved faces are approximated. How finely is set by the **mesh quality**.

**How to export bodies:**

1. Choose **File › Export…** (see Figure 307<!--abb:datei-menue-->).
2. Under **Format**, choose the format, for example **3MF**. The format with which you last wrote a file successfully is preselected; the very first time it is **3MF**. If the format does not work in the current document, for example **DXF (sketch)** without a sketch, **3MF** is preselected as well.
3. On the right, under **Bodies and components**, choose which bodies go into the file. **All** and **None** set all boxes at once. The components are indented as in the browser. A box at a component applies to all bodies in it and in the components below it. At the start the shown bodies are chosen; a hidden body is in the list marked “hidden”, and you can add it. If every body is hidden, all are chosen. If none is chosen, the button **Export…** stays off.
4. Under **Options for 3MF**, set the **Mesh quality** (see below). Figure 242<!--abb:export-dialog--> shows the dialog.
5. Check the **Suggested file name**. It is, for example, “Part-3D-print.3mf”.
6. Click **Export…**. The save window of the system opens.
7. There, choose folder and name and confirm.
8. The dialog says “Saved: Part-3D-print.3mf” (see Figure 243<!--abb:export-gespeichert-->).

![The dialog “Export” with format, choice of bodies and options](bilder/export-dialog.png)

![The dialog “Export” after saving](bilder/export-gespeichert.png)

**The mesh quality (3MF, STL and OBJ):**

| Mesh quality | Deviation at most | When |
|---|---|---|
| **Coarse** | 0.1 mm and 20° | Small file, the facets on curved faces are visible. For a quick preview. |
| **Normal** (default) | 0.02 mm and 10° | Enough for 3D printing. |
| **Fine** | 0.005 mm and 5° | Large file, smooth curves. For very small parts or smooth surfaces. |

The **deviation** says how far a triangle is at most from the real face (in millimetres), and how sharply two neighbouring triangles are bent against each other at most (in degrees). The unit of the file is always millimetres, even if your document shows another length unit.

**Components in the file:** If your document has several components (see section 9.52), **STEP** and **3MF** keep their names and their structure, however deep it is nested. **OBJ** has no nesting: there each body gets the path of its component as a group. **STL** and **IGES** hold only the bodies. Components without a chosen body are not in the file. A **part at several places** (see section 9.52) is in STEP and 3MF once, with all its places; in OBJ, STL and IGES each of its bodies stands at each place on its own. Figure 244<!--abb:export-komponenten--> shows the dialog for a device made of several components.

![The dialog “Export” with the components of a device](bilder/export-komponenten.png)

**STEP and IGES:** These formats write the bodies exactly, as HalfCube computes them. There is no mesh quality. A **mesh body** (an inserted STL or OBJ, see section 9.51) has no exact faces and is left out. After saving it then says, for example, “Saved: Part-CAD.step. 1 mesh body left out”. If all chosen bodies are mesh bodies, no file is made (code `HC-EXPORT-007`). The **colour** of a body is its appearance or that of its material (see section 14.4). A body without an appearance has no colour in the file. Two components with the same name stay two assemblies in STEP. **Names with umlauts in IGES:** The IGES format has no UTF-8. Letters up to U+00FF such as “ä” are written as one single byte (Latin-1), which a program that expects UTF-8 shows as the replacement character “�”; every other character becomes “?” or “_”. If you need the names unchanged, choose STEP.

**How to export a sketch as DXF:**

1. Choose **File › Export…** and under **Format** **DXF (sketch)**.
2. On the right there is now, instead of the bodies, the list **Sketch** with every sketch that is solved in the model. Choose one.
3. The suggested file name carries the name of the sketch, for example “Part-Sketch1.dxf”. Click **Export…**.

The file is a DXF of version R12, which almost every laser, milling and drawing program reads. Lines, circles, arcs and single points are exact. Ellipses, splines, conics and the outlines of text are written as **polylines**, chains of short lines that deviate at most 0.01 mm from the curve. **Construction geometry** is on a layer of its own, “CONSTRUCTION”, in grey, so you can hide it in the other program. Projected edges (see section 8.3) do not go into the file. The sketch is written in its own coordinates, that is, as you look onto its plane from above. The file is in **millimetres**: the R12 format has no field for the unit, so set millimetres in the other program if it asks.

**How to export the bill of materials:**

1. Choose **File › Export…** and under **Format** **Bill of materials (CSV)**, or click **Export…** in the bill of materials. Then the bill of materials is already chosen, and all bodies are chosen, also the hidden ones.
2. Under **Options for Bill of materials (CSV)**, set the **Separator** and decide about the box for Excel (see below).
3. The suggested file name is, for example, “Part-BOM.csv”. Click **Export…**.

**The options of the bill of materials:**

| Option | Choices | Default | What it does |
|---|---|---|---|
| **Separator** | Semicolon · Comma · Tab | Semicolon if the language has a decimal comma (for example German), otherwise comma | What separates the columns. Excel with a German language setting expects the semicolon. |
| **UTF-8 with byte order mark, so Excel recognises umlauts** | On · Off (box) | On | Writes a marker at the start of the file. By it Excel recognises that the text contains umlauts. Leave the box on if you open the file in Excel. |

**What is in the bill of materials:**

- a header row with the columns of the bill of materials (see section 14.7), with the unit in the heading, for example “Mass [g]”, a column **Hidden** (“yes” for hidden bodies) and, as the last column, **Path** with the way to the component from the top down, the names separated by “ / ” (for example “3D printer / Print head / Nozzle”),
- one row per body and a row **Total** (if a body lacks the material or the volume, the total stays empty and the reason stands there, for example “1 body without material”),
- line ends in Windows style and numbers with the decimal sign of the language you set in HalfCube.

> [!WARNING]
> If a text in a cell starts with =, +, − or @, a spreadsheet program can run it as a formula. HalfCube therefore writes a ' before it in such a case. This also holds if spaces come before it. The text stays readable but is never calculated as a formula.

**Where the file goes:** HalfCube writes **only** to the place you choose in the save window and adds the ending of the format. It sends the file nowhere. Writing is safe: an existing file is replaced only when the new one is complete. A geometry file may be at most 256 MiB, a bill of materials 16 MiB. The files name HalfCube as the program, but neither your user name nor your computer.

**If exporting fails:** A message names the file, the message of the system and a code `HC-EXPORT-001` to `-007`. **Copy** takes the whole message with its details. A file is never written half. The codes with their remedies are in section 20.8.

## 14.9 Importing (STEP, IGES, 3MF, STL, OBJ)

**Your goal:** You have a part from another CAD program, a print model or a scan and want to keep working with it in HalfCube or measure it.

**Importing** reads a STEP, IGES, 3MF, STL or OBJ file and shows you what is in it first. Only the button **Import** makes HalfCube take the file over. The file itself stays unchanged; HalfCube never writes to it and does not need it afterwards. The only exception: you can keep a HalfCube project **connected to the file** (see section 9.61).

**How to import a file:**

1. Choose **File › Import…** (the entry is above **Export…**), look for **Import** in the search, or **drag the file** onto the HalfCube window. On the start page, choose **Open or import**.
2. In the file window, choose the file. HalfCube reads it and fills the window **Import**.
3. Check the details (see below) and click **Import**. With **Cancel** or Esc nothing happens.

HalfCube recognises what the file is by its **content**, not by its extension. If the extension does not fit, a note under the format says so (“The extension “.stl” does not fit: the file is a 3MF package.”), and HalfCube reads the file anyway as what it is. A file HalfCube does not recognise is refused (code `HC-FILE-009`). A saved HalfCube project (`.hcube`) can be imported too; what is different then is at the end of this section. If you choose a file that is no project through **Open**, the same window opens with the target **As a new document**.

**The window has two columns:**

| Area | What it shows or does |
|---|---|
| **File** (left) | The name, the size and the recognised format. **Other file…** reads another file into the same window. A note about the extension is here. |
| **Target** (left) | **Insert into the current document** (the default; the import becomes another step after the last one, one step back takes it away again) or **As a new document** (replaces the open document; unsaved changes are asked about first). If the open document is empty and was never saved, the new document is the default. |
| **Unit and size** (left) | The unit of the file and the size in millimetres (see below). |
| **Content of the file** (right) | The components of the file, indented as in the browser, and each body with its name and, if the file names one, its colour. A body in which the check finds faults, and an open mesh, carry a tag. |
| **Structure** (right) | How the bodies are spread over components: **Keep components**, **One component** or **Single bodies** (see below). The sentence below it says what will be made. |
| **Found while reading** (right) | A list in plain sentences of what the file contains and what was noticed while reading (see below). |

**The unit:**

- **If the file names a unit** (STEP, IGES and 3MF usually do), it is shown with the factor to millimetres, for example “Inches, times 25.4”. HalfCube has converted the lengths already; the size is in millimetres, the numbers of the file in their own unit beside it. There is nothing to choose then. In the document HalfCube always calculates in millimetres.
- **If the file names none** (STL and OBJ), HalfCube suggests **millimetres** and says “Assumed: Millimetres”. You choose **Millimetres**, **Centimetres**, **Metres** or **Inches**; the size in the line below changes at once, and an unusual size (longer than a metre, or shorter than 2 mm in every direction) gets a note. If the mesh is longer than 1 in no direction, HalfCube suggests metres.
- A STEP or IGES file without a unit is read as millimetres by HalfCube, and the list says so.

**What becomes of the file:**

| Format | What is created |
|---|---|
| **STEP** (AP203, AP214, AP242) and **IGES** | One **base step** in the timeline. It holds every solid of the file as a body of its own, with the name and the colour from the file. Colours of single faces are kept. The step carries the name of the file without its extension. |
| **3MF** | One **Insert mesh** step per body of the file (see section 9.51), together in a group of the timeline. Each becomes a mesh body with its name and colour. |
| **STL** and **OBJ** | One **Insert mesh** step with one **mesh body** named after the file (see section 9.51). A mesh stays a mesh: HalfCube makes no exact faces from it. |

The colours become **appearances** of the document, one per colour (see section 14.4).

**The base step:** Its bodies are exactly what is in the file. They have **no history**: HalfCube recognises no holes, extrusions or fillets in them and rebuilds no steps. You can still use the bodies like other bodies: change them with later steps, put a sketch on one of their faces, measure and export them. The project stores the bodies themselves, so you no longer need the original file.

**Assemblies:** Many STEP and 3MF files hold assemblies of named parts. Under **Structure** you choose what becomes of them. Figure 245<!--abb:import-baugruppe--> shows the window with a STEP file that holds an assembly.

![The window “Import” with an assembly from a STEP file](bilder/import-baugruppe.png)

| Choice | What is made |
|---|---|
| **Keep components** (default) | Every assembly becomes a **component** with its name, nested as in the file (see section 9.52). Every part in an assembly gets a component of its own too. If the file holds no assemblies, the choice is greyed out. |
| **One component** | All bodies go together into one new component named like the file. |
| **Single bodies** | All bodies go into the target without a component of their own. |

- **Where to:** When you insert into the current document, everything goes below the **active** component. With **As a new document**, the top assembly of the file becomes the document itself.
- **Parts that occur several times:** If a part occurs more than once in a STEP file, for example four equal screws, and you keep the components, it becomes **one part at four places** (see section 9.52). Change it at one place and it changes at all of them. The list **Found while reading** says at how many more places it stands. With a 3MF file, with the assemblies dissolved and when the places cannot be read, separate components are made that do not change with each other; the list says that too.
- **Equal names:** If two components below the same one have the same name, the second gets a number.
- **Very deep assemblies:** Components can be nested at most 32 levels deep. Anything deeper goes into the lowest component possible. The list says so.

**The list “Found while reading”:** It names in plain sentences, without judging, for example:

- how many components come from the file, or that the assemblies were taken apart,
- at how many further places a part is there once more,
- how many **references to other files** the file holds (see below),
- how many shapes were left out because they are no bodies (open faces, curves, points),
- which bodies were joined from single faces (IGES stores bodies as single faces; HalfCube joins them along their shared edges, the faces themselves stay unchanged),
- which bodies have faults in their geometry according to the check,
- which meshes are not closed, and how many bodies carry a colour from the file,
- if the file names no unit, which unit applies and how big the body is then.

Under the list it says what HalfCube did: “Nothing was repaired or changed.” or, if faces were joined, that only what is named was changed.

> [!NOTE]
> HalfCube **repairs nothing** silently. A body with faults is taken over as it is in the file, and the list names it. Steps that work on such a body may fail.

**References to other files:** A STEP or IGES file can point to parts that are kept in other files. HalfCube reads only the file you choose. It never opens another file, not even when the file names a folder or a network path. The list says, for example, “References to other files: 2. They are not read along; if parts are missing because of that, please import them one by one.” The number counts every named file once. The names of the files are not listed. If parts are missing in your document, import the files of the missing parts yourself, one after the other. If the file holds no bodies at all and only references, it cannot be read (see below).

**Limits:** A STEP or IGES file may be at most 256 MiB, have at most 2000 bodies with at most 500,000 faces together, and nest assemblies at most 32 levels deep. Assemblies and parts together may be at most 10,000; every place counts. For 3MF, STL and OBJ the limits of mesh files apply (see section 9.51). All mesh files of a document together must not bring the project file over its limit (code `HC-FILE-018`, nothing is taken over). A larger file is refused (code `HC-FILE-017`); the message names the limit.

**If the file cannot be read:** Instead of the content the window shows a message with the file and a code (`HC-FILE-009` or `HC-FILE-017`), which you can copy. The exact reason is under **Technical details**. If the file consists only of references to other files, the message says: “The file holds no bodies itself and only refers to other files. These are not read along; please import them one by one. Nothing was changed.” **Import** is locked; with **Other file…** you choose another. Nothing is changed; the previous document stays open.

### Inserting a HalfCube project

A finished part that you have saved as a project already (a drawer unit, for example) comes into another document the same way: **File › Import…** and choose the `.hcube` file, or drag the file onto the HalfCube window. **Open** is something else: it replaces the open document with the project.

1. Choose the project file. On the right the window shows the components and bodies of the file and the number of its steps and parameters.
2. Under **Put into the document**, leave **As a copy** chosen. The other choice, **Keep it connected to the file**, is explained in section 9.61.
3. Under **New component**, enter a **name** (the name of the file is suggested), and under **Belongs to** choose the component the part is to lie in (the active one is suggested).
4. Click **Import**. A single **Undo** takes all of it out again.

**What you get as a copy:** A new component with everything the file holds: its components, sketches, steps, bodies, materials, appearances, selection sets and parameters. The part stays parametric: you change its parameters and steps like your own. It is a **copy of its own**. If you change the file later, the part here does not change, and the other way round. You can insert the same file several times, also a project into itself (as a copy).

**What has another name or is missing** is said by the list **Found while reading** before you import:

- **Parameters:** If a name exists already, the inserted parameter gets a new one; `Width`, for example, becomes `Width_2`. All formulas of the part follow. The parameter `Width` of your document does not change the inserted part.
- **Units:** If the file has another document unit, all dimensions stay as large as they were. Numbers without a unit in formulas get the unit of the file written behind them for that.
- **A file that is rolled back:** If the rollback marker of the file is not at the end, the steps behind it come in suppressed.
- **Not included** are the settings of the project, its saved views, its analyses and its animations. If there are animations, the list says “Animations belong to their document and stay behind” with their number.

**Position:** The part lies at the same coordinates as in its file. Its steps stand in the timeline where a new step would go too, normally at the end.

**If it does not work:** If the file comes from a newer HalfCube version (`HC-FILE-005`) or is damaged (`HC-FILE-003` or `HC-FILE-004`), the window says so in place of the content. If your document would go beyond a limit or could not be computed, it says `HC-FILE-019` with the reason. In all cases your document stays as it was.

## 14.10 3D printing

**Your goal:** You want to print your bodies and open them in your slicer without the detour of saving a file first.

A **slicer** is the program that cuts a 3D model into layers for your printer, for example Bambu Studio, OrcaSlicer or PrusaSlicer. **3D print** writes your bodies as a 3MF file (like **Export** in the format 3MF, see section 14.8, but without the structure of components, so that every body is an object of its own in the slicer) and opens it in the slicer. Orienting, supports and the slicing itself are done there. The document does not change.

**Where you find it:**

- the button **3D print** on the right of the row with the tab **Body**, above the toolbar,
- **File › 3D print…** (below **Export…**),
- the search (key S): “3D print”.

The button has two parts. A click on **3D print** sends the bodies at once. The small arrow next to it opens a menu with the other choices. While there is no body yet, the button is greyed out.

**The first click:**

1. Click **3D print**. HalfCube looks for slicers on your computer once and remembers what it finds.
2. If it found more than one, the window **Which slicer?** asks. It shows each program with its location. Choose one and click **Open in …**.
3. HalfCube writes the file and starts the slicer with it. At the bottom right it says “Halter.3mf handed to OrcaSlicer”, and below how many bodies it were and with which mesh quality.

From then on the click asks nothing: it sends the shown bodies to the remembered slicer, with the mesh quality from the settings. The tooltip of the button names the slicer, for example “Open in OrcaSlicer”.

**Which bodies go into the file:** The shown ones. A hidden body is left out, and the message after sending names it: “„Screw“ is hidden and left out.” If all bodies are hidden, all go into the file. Each body becomes an object of its own with its name and its colour, in millimetres.

**The menu of the arrow:**

| Entry | What it does |
|---|---|
| **Open in** with the slicers found | Sends the bodies to this slicer and remembers it as the new slicer of the click. The one used last is marked. |
| **Choose another program…** | Opens the system's file window. Choose the program file (`.exe`) of another slicer there, for example UltiMaker Cura. HalfCube remembers it and gives it the 3MF file as the last argument when it starts it. |
| **Bodies and quality…** | Opens a short window: you choose the bodies (at first the shown ones; a hidden one is listed with “hidden”) and the mesh quality for this one print. **Open in …** sends them. |
| **Settings…** | Opens the settings on the tab **Printing** (see below). |

**File › 3D print…** opens the window **Bodies and quality** directly; the very first time it asks for the slicer first.

**If no slicer is found:** The window **No slicer found** offers two ways:

- **Choose program…**: like **Choose another program…** above.
- **Save 3MF…**: saves the file through the save window to a place of your choice, like **Export**. You then open it yourself.

On Windows HalfCube looks for **Bambu Studio**, **OrcaSlicer** and **PrusaSlicer**: in the entries of the installed programs and in the usual program folders. On Linux and macOS it does not look by itself yet; there you choose the program with **Choose program…**. If you install a slicer later, the next click finds it as long as none is remembered yet. Otherwise click **Search again** in the settings.

**Colours in Bambu Studio:** The file carries the colour of each body (its appearance or the colour of its material, see section 14.4). When Bambu Studio opens the file, it asks which filament belongs to which colour. The message after sending reminds you of that. Which filament and which nozzle a body gets, you set in the slicer.

**The tab “Printing” in the settings:**

| Setting | What it does |
|---|---|
| **Slicer** | The programs found and the one you chose yourself, each with its location. The chosen one gets the file on a click. **Choose another program…** adds one more, **Search again** looks for slicers once more. |
| **Mesh quality** | **Coarse**, **Normal** (default) or **Fine**, as when exporting (see section 14.8). Applies to every click. |
| **Cache folder** | The folder HalfCube writes the files for the slicer into. **Open folder** shows it in Explorer, **Empty** deletes all files in it. |

**The cache folder:** HalfCube writes the file into a folder of its own in its data folder (`%APPDATA%\HalfCube\print-cache`), one file per document with the name of the document, for example “Halter.3mf”. A new print of the same document replaces it. Files older than 30 days are deleted when HalfCube starts. It only deletes files directly in this folder, never anything else.

> [!NOTE]
> HalfCube only starts a program it found itself or that you chose in the file window. It hands it only the 3MF file and does not wait for the program. On Windows it only takes program files with the extension `.exe`.

**If something fails:** A message names the file or the program, the system's message and a code `HC-PRINT-001` to `-008`. **Copy** takes it with its details. If the slicer does not start (`HC-PRINT-006`), the file is ready anyway: **Show file in folder** shows it, **Choose another slicer…** opens the settings. The codes are listed with remedies in section 20.8.

# 15 Drawings

A **drawing** is a sheet with views of your part and with dimensions. You pass it on, for example to a workshop, or lay it next to you while you build. HalfCube makes the sheet from your model. Then you change it the way you need it and save or print it.

A few words that appear in this chapter:

- **Sheet:** the white page with the views and dimensions.
- **View:** the part seen from one direction, for example from above.
- **Dimension:** a number with lines and arrows that says how long something is.
- **Title block:** the box at the bottom right with title, material, name, date and more.
- **Scale:** how much smaller or larger the part is drawn. At 1:5, 1 mm on the paper is 5 mm on the part.

## 15.1 The most important things in brief

1. Build a body in Design.
2. Click **Drawing** at the right end of the tab row. The sheet is ready, with views and dimensions. If your model consists of several different parts, several sheets are made at once.
3. Check the sheet. Drag the dimensions where you want them and add the missing ones yourself.
4. Click **Output** at the right of the toolbar, choose **PDF** and save (see section 15.11).
5. Print at “Actual size” (100 %).

## 15.2 Your first sheet

**How to make a sheet:**

1. Build at least one body in Design.
2. Make the component you want to draw the active one (see section 9.52). If the top component is active, the whole document goes on the sheet.
3. Click **Drawing** at the far right of the tab row (Figure 246<!--abb:zeichnung-knopf-->).
4. HalfCube calculates for a moment and shows the sheet. With several different parts a whole set of sheets is made (see section 15.2.1).

![The button “Drawing”](bilder/zeichnung-knopf.png)

Without a body the button is grey. Its tooltip says: “Build a body in Design first.”

You can also get there with the workspace button at the far left: choose **Drawing**. If the part has a sheet already, the button opens it and does not make a second one. You add another sheet at the tabs at the bottom (see section 15.2.1). You make a second drawing of the same part in the browser (see section 15.14).

**What you see** (Figure 247<!--abb:zeichnung-fenster-->):

![The window in the Drawing workspace](bilder/zeichnung-fenster.png)

1. **Toolbar** with the tab **Sheet**: Paper, Scale, Views, Section, Detail, Dimension, Automatic, Parts list, Visible edge, Grain, Note, Draw.
2. **Output:** saves the drawing as a file or prints it (see section 15.11).
3. **Drawings** in the browser: all drawings of the document.
4. **View bar:** Pan, Zoom and Fit all.

Below the drawing table are the **tabs** of the sheets.

**What HalfCube puts on the sheet by itself** (Figure 248<!--abb:zeichnung-blatt-->):

- The views needed to understand the part. Usually these are the top view, the front view and the view from the left. Flat boards and turned parts get fewer.
- The outer sizes, position and size of cut-outs and holes, radii, diameters, steps and depths (see section 15.4).
- Hidden edges in the front view as dashed lines.
- Centre lines on round holes.
- Paper A3 landscape, A2 for very large parts, and a fitting scale. From A3 upwards a new sheet gets **Zones in the margin** (see section 15.3).
- The title block with title, material and date.

![A finished sheet](bilder/zeichnung-blatt.png)

Dimensions are in the length unit of the document (see section 20.4), with as many decimal places as there. The unit stands in the title block, for example “Dimensions: in mm”.

**Looking at the sheet:** It lies on a drawing table and is white in every colour theme.

- Zooming and panning work with the mouse wheel, middle button and touchpad as in the 3D view. You cannot rotate the sheet.
- At the bottom of the view are **Pan**, **Zoom** and **Fit all**.
- On the keyboard: the arrow keys pan, plus and minus zoom, 0 or Home shows the whole sheet.

### 15.2.1 Several sheets

A drawing can have several sheets. Each sheet has a **tab** at the bottom (a small button with number and name). A click shows the sheet (Figure 249<!--abb:zeichnung-blaetter-->).

![The tabs of the sheets](bilder/zeichnung-blaetter.png)

**What one click makes for an assembly:** If there are at least two different parts, **Drawing** makes all of this in one go:

1. Sheet 1 with the whole model and numbers at the parts.
2. Sheet 2 with the **Cut list** (see section 15.2.2).
3. Then one sheet for each different part.

HalfCube calculates the lines of a sheet only when you look at it. While the sheets are being made, it says “Making the sheets …”. **Cancel** stops it, and nothing is made. With more than 198 different parts only the first sheet and the cut list are made. You are told so.

**Adding a sheet:**

1. Click the **plus** beside the tabs (**Add another sheet**).
2. Choose **Empty sheet** (you then put views on it with **Views**) or, under **Sheet for a part**, a part.

**Changing a sheet:** Right-click its tab.

| What you want | How |
|---|---|
| Rename | **Rename**, **F2** or double-click the tab |
| Change the order | **Move left** or **Move right**, drag the tab, or **Ctrl + Shift + arrow key** |
| Delete | **Delete** or **Del**. HalfCube asks first. |

The arrow keys walk from tab to tab, Enter shows the sheet. If not all tabs fit side by side, use the arrows at the edge or the mouse wheel. The last sheet always stays. You delete a whole drawing in the browser on the left.

### 15.2.2 Cut list and numbers

The **cut list** is a table of all the parts you have to cut. It lies on a sheet of its own, A4 portrait.

**How to make it:**

1. Click **Parts list** in the toolbar.
2. HalfCube makes the list as the second sheet and puts numbers at the parts on the first sheet.

If the list exists already, the button shows it. For an assembly it is made by itself (Figure 250<!--abb:zeichnung-stueckliste-->).

![The cut list](bilder/zeichnung-stueckliste.png)

| Column | Content |
|---|---|
| **No.** | The number of the part, as at the picture |
| **Part** | Name |
| **Qty** | How many |
| **Material** | Material of the part |
| **Length**, **Width**, **Thickness** | Finished size. Round parts show length and diameter (⌀). |
| **done** | A box to tick on the printout |

- **Equal parts** share one row. Equal means: one can be turned and moved so that it covers the other exactly, and the material is the same. Mirrored parts are different parts.
- The list is sorted by material and then from large to small.
- For some shapes, for example angle brackets or freely shaped parts, no size can be told. Then it says “–”.
- A new part is marked “new”. A long list runs over several pages.

**Changing a row:**

1. Click the row. A bar appears above it.
2. Type another name, or click **Leave out**.

Parts left out are listed under **Not in the list:**. **Put back** brings them back.

**A part without its own sheet:** If the drawing has sheets for single parts and one is missing, the list sheet says for example “Part 5 has no sheet of its own.” Click **Make a sheet** in that note. If more than four are missing, use the plus beside the tabs.

**The numbers at the picture** (Figure 251<!--abb:zeichnung-nummern-->) stand in circles, with a line to the part.

![Numbers at the picture](bilder/zeichnung-nummern.png)

- Drag a number to move it. With the arrow keys it moves in steps of 1 mm, with Shift in steps of 10 mm. The other numbers stay where they are.
- A click shows name and quantity. The bin removes the number.
- If a number is missing, click **Place missing numbers** at the top of the sheet.
- A part that is visible in no view (for example a hidden dowel) is in the list but gets no number at the picture. You are told so.
- A part keeps its number, even when new parts are added before it.

**When the part changes:** If the quantity or a size changes, the row is yellow. A new part is yellow too, a gone one red. Check the row and click **Looks right**, at the row or at the top for all.

## 15.3 Paper and scale

**How to choose the paper** (Figure 252<!--abb:zeichnung-papier-massstab-->):

1. Click **Paper** in the toolbar.
2. Under **Paper**, choose a format: **A0** to **A5**, **Letter** or **Tabloid**.
3. Under **More formats** you find **ANSI C**, **ANSI D**, **ANSI E**, **Legal** and **Arch A** to **Arch E1**.
4. To turn the sheet, choose **Landscape** or **Portrait** in the same menu.

A format that the title block does not fit on is grey. The note says: “The title block does not fit on this paper. Take a larger one.”

**Own size:**

1. In the menu **Paper**, under **Own size**, enter the **Width** and the **Height**, each from 100 to 2000 mm.
2. Click **Apply**.

The same menu has two ticks:

- **Zones in the margin:** divides the margin into zones with letters and numbers. This lets people name a place, for example “B3”. New sheets from A3 upwards have the tick set.
- **Number, mass and state in the title block:** shows or hides this row of the title block (see section 15.9). As long as the sheet has a table of changes, the table needs the row. Then you cannot remove the tick.

A new sheet is landscape.

**How to choose the scale:**

1. Click **Scale**.
2. Choose a scale from the list.

The largest scale that fits on the sheet is marked “Largest that fits”. If you choose it, HalfCube looks for the scale by itself again, even if you change the paper later. Scales that are too large are grey, with the note “Does not fit on A3 landscape”.

**Own scale:**

1. Under **Own scale**, enter two numbers, for example 1 : 2.5. The first is for the paper, the second for the part.
2. Click **Apply**.

Anything between 1000 : 1 and 1 : 1000 is possible.

![The menus “Paper” and “Scale”](bilder/zeichnung-papier-massstab.png)

### Template for new drawings

Have you set up a sheet the way you always want it? HalfCube can keep that for your new drawings (Figure 253<!--abb:zeichnung-vorlage-->).

1. Set up the sheet.
2. Click **Paper**.
3. At the bottom of the menu click **Keep as template for new drawings**.

![The template in the “Paper” menu](bilder/zeichnung-vorlage.png)

Under **Forget template** you see what is kept, for example “Kept: A3 landscape, with zones”. A tick at the top shows that the sheet matches the template exactly.

| In the template | Not in the template |
|---|---|
| Paper and orientation, **Zones in the margin** | Views, dimensions and scale |
| The way of dimensioning (see section 15.4) | Title, material, number, revision and date |
| Tolerance, edges and mass in the title block | Name and logo (see section 16.15) |
| Notes | |

- The template applies to **new** drawings. It does not apply to a sheet you add to a drawing that already exists.
- There is one template. Keeping another sheet replaces the old one.
- The template stays on this computer.
- The cut list cannot be a template.
- If the template holds a tolerance, it replaces the tolerance from the settings.
- **Forget template** deletes it. The settings offer this too.
- If the kept template is damaged, a note above the sheet says so. New drawings then start without it.

## 15.4 How the sheet is dimensioned

Click **Automatic** (Figure 254<!--abb:zeichnung-anordnung-->). Under **Layout** there are three ways:

| Way | What it does | Good for |
|---|---|---|
| **From one edge** (default) | Every position is measured from the left and from the front. | Cutting and marking out, because errors do not add up |
| **As a chain** | Each dimension continues from the last. The last one of the chain is in brackets, because it follows from the others. | Parts with many distances in a row |
| **With a table** | Cut-outs in the top view get numbers in circles. Their position, size, depth and corners are in a table (at most 20 rows). | Boards with many cut-outs, for example worktops |

![The menu “Automatic”](bilder/zeichnung-anordnung.png)

**Make automatic dimensions again** is in the same menu. Your own dimensions stay.

- Your own dimensions are all those you placed, moved or added text to.
- An automatic dimension you deleted comes back with “make again” or with another layout. Another paper or scale does not bring it back.

When HalfCube does not dimension everything:

- For an assembly or several bodies only the outer sizes are shown. You add the rest yourself.
- For very detailed parts (more than 40 dimensions in one view) only the outer sizes are shown. The sheet then says: “The part is too detailed for all dimensions. The most important ones are shown.”
- Slanted and curved faces sometimes get no dimension. A note on the screen then says that you add those yourself.

### Holes and cut-outs: number and depth

A **cut-out** here is any opening in the part: a hole, a pocket, a slot or an opening that goes through.

| On the sheet | Meaning |
|---|---|
| **2× ⌀8 × 5 deep** | Two holes of diameter 8, each 5 deep |
| **⌀8 through** | A hole of diameter 8, right through the part |
| **Cut-outs go right through.** | All cut-outs go through. The depth is then not written at each one. |
| **depth open** | HalfCube cannot tell the depth for certain. |

- Holes are only counted together if diameter and depth are the same.
- An automatic diameter dimension says everything about its hole, countersink and thread included (see section 15.7.2).
- For pockets and slots the depth stands inside the opening or beside it with a leader line.
- The table has the columns **No.**, **Cut-out**, **from left**, **from front**, **Size**, **Depth** and **Corners**.
- If a depth is missing anywhere, HalfCube says so on the sheet and again before the output. Then write the depth on the sheet as a note (see section 15.8).

## 15.5 Views

**How to choose the views** (Figure 255<!--abb:zeichnung-ansichten-->):

1. Click **Views** in the toolbar.
2. Under **On this sheet**, set or remove the ticks. You can choose front view, top view, view from the left, view from the right, back view, view from below and pictorial view.

Without a tick the view is not on the sheet. Its dimensions are kept and come back when you tick it again. The **pictorial view** is a three-dimensional picture and is not put on the sheet by itself. It takes no dimensions.

A blind hole (a hole that does not go through) or a pocket may be visible only from below, from the right or from behind. Then HalfCube puts that view on the sheet by itself.

![The menu “Views”](bilder/zeichnung-ansichten.png)

Under **Special views** the same menu has:

| Entry | What you get |
|---|---|
| **Half section** | One half open, the other from outside (see section 15.5.4) |
| **Broken-out section** | One place broken open, to look inside (see section 15.5.5) |
| **Slanted face** | Straight at a slanted side (see section 15.5.6) |
| **Shorten** | A long part shortened in one or more places (see section 15.5.3) |
| **Exploded view** | The parts moved apart, for assembling (see section 15.5.7) |

**How to change one view** (Figure 256<!--abb:zeichnung-ansicht-leiste-->):

1. Click the view. A small bar appears above it.
2. If needed, set **Hidden edges** (edges behind the material, dashed) or **Smooth edges** (transitions between faces without a crease).
3. The bin takes the view and its dimensions off the sheet. Undo brings it back.

![The bar at a view](bilder/zeichnung-ansicht-leiste.png)

**How to move a view:** Drag it with the mouse. Views that belong together stay in line. The top view, for example, can only be dragged up and down, the view from the left only sideways. If you move the front view, the others come along. With the arrow keys it moves in steps of 1 mm, with Shift in steps of 10 mm.

### 15.5.1 Section: looking inside

A **section** shows what the part looks like inside, as if you had sawn it along a line. The line is called the **cutting line**, the cut faces are hatched (filled with slanted strokes). The model itself stays whole.

**How to make a section** (Figure 257<!--abb:zeichnung-schnitt-->):

1. Click **Section** in the toolbar.
2. Click the start of the cutting line beside or on a straight view (not on the pictorial view).
3. Click the end of the line. You can also hold the mouse button and drag from start to end.
4. For a stepped line click further points. Finish the line with **Finish line**, with a double-click or with Enter.
5. Click where the section goes.

![A section through the part](bilder/zeichnung-schnitt.png)

The section is called, for example, “Section A–A”. In the picture the line runs through a dowel. It is left whole (see below, “Leaving parts whole”). The letters at the line and above the section belong together. If you click the centre of a hole, the line stays in that centre even after changes.

**Changing the cutting line:** Click the line. Drag a piece with the mouse or the arrow keys. The bar holds:

- **Reverse direction:** looks from the other side.
- **…**, with **Letter** (one or two letters from A to Z), **Add a step** and, if the line hangs on an edge, **Detach from the edge**.

For a new step, first click the line where it should be, then where the line continues. If the place the line hung on is gone, it turns red. It stays where it was last.

**Section with a bend:** The cutting line may turn off in one place. A section of a round flange, for example, then shows the middle and a hole set off at an angle (Figure 258<!--abb:zeichnung-knick-->).

1. Click **Section**.
2. Tick **With a bend** in the hint at the top.
3. Click the start of the line, at the edge of the part.
4. Click the place where the line turns off, for example the middle.
5. Click the end of the line, for example the centre of the offset hole.
6. Click where the section is to lie.

![A section with a bend](bilder/zeichnung-knick.png)

The section shows both pieces side by side, each in its true length. There is no line at the bend.

- If the third point is too close to the bend or straight ahead, HalfCube does not take it and says why.
- To change the line, click it. Drag the bend or the end point, with the mouse or the arrow keys.
- **…** and then **Take the bend out** makes the line straight again. Dimensions in the piece behind the bend are removed with it. **Ctrl + Z** brings everything back.
- A section that is already straight cannot get a bend later. Delete it and make it again.
- **Half section**, **Add a step**, **Shorten**, a detail and a hole table are not possible at a section with a bend.
- No dimension reaches over the bend, because it would be wrong at the part. Measure each piece by itself. Only the diameter of a hole exactly at the bend works.
- Your own centre lines can only be set in the piece before the bend.
- What lies behind the cut face can break off at the bend or appear twice. Check the section.
- If the part changes so that the line no longer turns off, the section is missing. A note says so. Draw the line again.

**When a section no longer shows a place:** If you move the cutting line or change the part, the place of a dimension can disappear from the section. The dimension turns red and is not in the output. The card says “This view no longer shows the place”. When the section shows the place again, the dimension comes back by itself. This applies to every section.

**Leaving parts whole:** Dowels, screws or bolts are often not cut in drawings. HalfCube does not guess this. You choose it yourself:

1. In the section, click the hatched face of the part.
2. Click **Do not cut**. With the tick **All with number …** it applies to all equal parts of the cut list.

To undo it: click the section, then **Not cut**, and remove the tick. The choice applies to all sections of the drawing.

> [!NOTE]
> Mesh bodies (STL, 3MF, OBJ) are not cut. If the sheet is for a single body only, that body is always cut.

**Dimensions in a section:** Set them as usual (see section 15.6), also on the cut lines, that is, the borders of the hatched faces. If you pick the short line at the end of a cut board, the dimension shows its thickness. HalfCube only offers lines where the number matches the picture. A hole cut beside its centre gets no dimension there, for example. You can also attach a note with a line to a cut line (see section 15.8.1).

### 15.5.2 Detail: enlarging a place

A **detail** shows a small place larger. A circle marks it in the view.

**How to make it** (Figure 259<!--abb:zeichnung-einzelheit-->):

1. Click **Detail**.
2. In a view, click the centre of the place.
3. Drag or click until the circle is large enough.
4. Click where the detail goes.

![A detail](bilder/zeichnung-einzelheit.png)

The heading is, for example, “Detail Z, 2 : 1”. The letters of details run backwards from Z. Dimensions in the detail show the true size. A detail of a detail is not possible.

Click the circle or the detail to change the **Scale of the detail**. You change the **Letter** at the circle under **…**. You can move and resize the circle.

### 15.5.3 Shortening long parts

A long part, for example a batten, often fits on the sheet only very small. **Shorten** leaves out a piece. Break lines show the place. The dimensions still show the true length.

**How to let HalfCube shorten:**

1. Click the view.
2. In the bar, click **Shorten**.

HalfCube then suggests a piece where nothing changes, so no hole is lost, not even one shown dashed. If there is no such piece, HalfCube says “There is no uniform stretch to shorten here.”

**How to choose the piece yourself:**

1. Click **Views** and then **Shorten**.
2. In a view, click where the piece to leave out begins.
3. Click where the piece ends.

Something has to stay at both ends. A view can be shortened in at most 5 places. The bar then says how many breaks there are. **One more** adds another, **Show in full again** takes them back.

- If something lies in a piece you chose yourself, HalfCube tells you in a note.
- If a break leaves nothing out any more, for example after a change of scale, the whole view is shown. A note says so.
- The pictorial view, details and views with a broken-out section cannot be shortened.

If you remove a view that a section or a detail was taken from, they go with it. Undo brings everything back. If you only remove its tick in the menu **Views**, the section and the detail stay. Their line or circle is then missing, and a note says so.

### 15.5.4 Half section

A **half section** shows one half of a part cut open and the other from outside. It suits parts that look the same on both sides (Figure 260<!--abb:zeichnung-halbschnitt-->).

1. If possible, first make a straight section without steps (see section 15.5.1).
2. Click **Views** and then **Half section**.
3. If there is no suitable section yet, draw the cutting line now. HalfCube makes it a half section.

With a straight section chosen, you can also set the tick **Half section** in the bar.

![A half section](bilder/zeichnung-halbschnitt.png)

Under **…** (**More options**) you set:

- **Show the other half:** cuts the other side open.
- **End at an axis:** then click a round part or a hole. The section ends at its middle. Without this it ends at the middle of the part.
- **Reverse direction:** looks from the other side.

If the cut goes through the middle, it is called just “Half section”. If it lies beside it, it is called “Half section A–A”, and the cutting line stands in the other view. A half section shows no hidden lines. If the part is not the same on both sides there, HalfCube warns you that a half section can mislead.

### 15.5.5 Broken-out section: breaking one place open

With a **broken-out section** you break open only a small place to look inside (Figure 261<!--abb:zeichnung-ausbruch-->). It needs a view that looks straight at the part and is not shortened.

1. Click **Views** and then **Broken-out section**.
2. Draw around the place with the mouse button held, or click it corner by corner.
3. Close the outline: click the first point, double-click, press Enter or click **Finish outline**.

![A broken-out section](bilder/zeichnung-ausbruch.png)

A right click or Esc removes the last point while you draw. At first the opening reaches the middle of the part. Click it to see the bar:

- **Depth:** how far it goes in from the front.
- **Up to an edge** (later **Another edge**): then click the edge in a view that the opening should reach.
- **Draw again:** draws the outline anew.
- The bin or **Del** removes the broken-out section.

You can drag the outline or move it with the arrow keys. A view holds at most 8 broken-out sections. If one hits no part or has no depth, HalfCube says so.

### 15.5.6 Slanted face

A slanted side looks shortened in the normal views. The **auxiliary view** looks straight at it, so it shows its true shape (Figure 262<!--abb:zeichnung-schraege-->).

1. Click **Views** and then **Slanted face**.
2. Click a slanted flat face, or its edge seen from the side.
3. Click where the view goes.

![A view of a slanted face](bilder/zeichnung-schraege.png)

At the starting view an arrow with a letter shows the direction of sight. The new view is called “Auxiliary view”. Under **…** you can give it a **Scale** of its own. If no flat slanted face can be seen, HalfCube says so.

### 15.5.7 Exploded view: moving the parts apart

An **exploded view** shows the parts moved apart. This shows how something is assembled (Figure 263<!--abb:zeichnung-explosion-->). It needs at least two parts.

1. Click **Views** and then **Exploded view**.
2. HalfCube puts the view with numbers on a sheet of its own. If it exists already, it is shown.

![An exploded view](bilder/zeichnung-explosion.png)

Click the view. In the bar you set:

- **Exploded:** switches moving apart on and off. You also find this tick at a pictorial view with several parts.
- The slider **How far the parts are moved apart:** 0 to 100 %.
- **Guide lines:** lines that show where each part belongs.
- Under **…:** the **Scale** (**Same as the sheet** or one of its own), **Show threads** and, with guide lines on, **Guide lines of the parts**.

If the view does not fit well on a sheet with other views, give it a scale of its own.

### 15.5.8 Shaded pictorial view

A shaded pictorial view is filled with the colours of your part. The shape can be seen at a glance (Figure 264<!--abb:zeichnung-schattiert-->).

1. Put the pictorial view on the sheet (**Views**, tick **Pictorial view**).
2. Click the pictorial view.
3. Tick **Shaded** in the bar.

![A shaded pictorial view](bilder/zeichnung-schattiert.png)

The exploded view has the tick as well. The lines stay as they are.

- The fill uses the base colour of the bodies and of single faces. Patterns such as wood grain do not appear.
- Transparent parts are drawn opaque.
- The fill is in PDF, SVG, PNG and in print, but not in a DXF file.
- With very large models the fill can be left out. Then only the lines are there, and a note says so.

## 15.6 Adding dimensions yourself

1. Click **Dimension** in the toolbar.
2. Click an edge. A circle gets its diameter, an arc its radius, a straight edge its length. For a round face seen from the side, you pick each of its two side lines on its own.
3. To measure the distance between two edges, click the second edge. If the two straight edges do not run the same way, you get an angle dimension (see section 15.6.1).
4. Click where the dimension goes (Figure 265<!--abb:zeichnung-mass-setzen-->).

![Placing a dimension](bilder/zeichnung-mass-setzen.png)

A text at the bottom of the sheet tells you what comes next. The tool stays on so you can add the next dimension. Both edges must be in the same view.

- A **right click** drops the choice you started.
- **Esc** cancels step by step: first the started choice, then the tool.
- **With the keyboard:** Tab goes to the edges, the arrow keys walk from edge to edge, Enter picks. Then move the dimension with the arrow keys and set it with Enter.

Sometimes no dimension is possible at a place. HalfCube then says why:

| Message | What you do |
|---|---|
| “No dimension can be measured between these places. Pick others.” | Pick other edges. |
| “This edge does not end in two corners. Pick another edge.” | Pick another edge. |
| “A pictorial view has no dimensions. Set the dimension in another view.” | Use the top view, for example. |

### 15.6.1 Angles

1. Click **Dimension**.
2. Click two straight edges, one after the other, that do not run in the same direction.
3. Move the mouse. This picks which of the four angles you measure and how far out the arc lies.
4. Click to place the dimension.

If one of the edges leans out of the sheet, HalfCube refuses: “This leans out of the sheet. Measure the angle in a view that shows it truly.” Parallel edges give no angle but the distance. You can drag the arc later like any dimension.

### 15.6.2 Thickness with one click

1. Click **Dimension**.
2. Click a flat face that the view shows straight from the front. No edge may be picked yet.

In a section one click on the short cut line at the end of a board is enough. Then you place the dimension (see section 15.5.1).

The sheet then says, for example, “t = 19”. It is measured to the opposite face behind. If that cannot be told for certain, HalfCube says so and advises a side view. Tab reaches the faces too.

### 15.6.3 Chain and baseline dimensions

With these two you set many dimensions at once (Figure 266<!--abb:zeichnung-masskette-->):

- **Chain dimensions:** each dimension continues from the last.
- **Baseline dimensions:** all dimensions start at the first point.

1. In the toolbar, click **Draw** and then **Chain dimensions** or **Baseline dimensions**.
2. Click corners or centres of circles one after another, all in the same view. A second click on a point removes it.
3. From two points on, click beside the view. The dimensions go there. Whether they measure across or upright depends on where the pointer is.

![Setting baseline dimensions](bilder/zeichnung-masskette.png)

Esc discards. At most 100 points are possible. Afterwards they are ordinary dimensions that you move, change and delete one by one.

### 15.6.4 Ordinate dimensions and hole table

An **ordinate dimension** measures every hole from the same place, the **origin** (the zero point). Each hole gets two numbers: one level, one upright. The number stands at the end of a line (Figure 267<!--abb:zeichnung-koordinaten-->).

1. Click **Draw** and then **Ordinate dimension**.
2. Click the origin: a corner or a circle. If the corner is rounded, click an upright and a level edge instead.
3. Click every hole that gets a dimension, in the same view. A second click takes it out again.
4. Set the ticks if needed (see below).
5. Click **Done** or press Enter.

![Ordinate dimensions with a hole table](bilder/zeichnung-koordinaten.png)

| Tick | Effect |
|---|---|
| **With table** | The holes get numbers. A table gives **X** (level), **Y** (upright) and **Size** for each number. |
| **Leave out double dimensions** | Automatic dimensions that say the same are removed. The tick is set, and it only appears if the view has automatic dimensions. |

After **Done**, HalfCube tells you at the bottom how many double dimensions it left out. **Make automatic dimensions again** brings them back (see section 15.4).

**Changing and deleting:**

- Delete a single dimension with **Del**.
- All at once: click one of them, then **…** and **Delete all dimensions from this origin**. The table stays.
- The direction of an ordinate dimension stays fixed. If you want another one, delete it and set a new one.

**The hole table:**

- Drag it into place. The arrow keys move it in steps of 1 mm, with Shift 10 mm.
- Click a row or a number. **Remove row** or **Del** takes the row away.
- **Yellow row:** The hole has changed. Check it and click **Looks right**.
- **Red row:** The hole is missing. It is not on the paper. Click **Remove row**.
- If the card says **The origin is missing**, delete the table and make it again.
- The bin in the card deletes the whole table.

A view has at most one hole table. If it already has the table of numbered cut-outs (way **With a table**), a hole table is not possible. A sheet holds at most 4 hole tables with up to 100 holes each.

## 15.7 Moving, labelling and deleting dimensions

**How to move a dimension:** Drag it. The dimension line snaps into rows, the first row is 10 mm beside the view. If the text does not fit between the arrows, it follows the pointer to the nearer end. With the arrow keys you move a chosen dimension from row to row.

**How to add text** (Figure 268<!--abb:zeichnung-mass-leiste-->):

1. Click the dimension. A card appears above it.
2. Type into the field **Text after** and press Enter.
3. Click **…** (**More options**) for **Text before**, **Decimals**, **In brackets** or **Exact size (framed)**.

The number itself always comes from the model. You cannot overwrite it. If you want another size, change the part.

![The card at a dimension](bilder/zeichnung-mass-leiste.png)

**How to delete a dimension:** Select it and press **Del**, or click the bin in the card.

### 15.7.1 Tolerances and fits

A **tolerance** says how far the finished part may differ from the dimension. A **fit** is a standardised tolerance for parts that go into each other, for example a shaft and a hole.

**How to give a tolerance:**

1. Click the dimension.
2. In the card, choose the kind:

| Kind | What you enter |
|---|---|
| **None** | Nothing. The tolerance of the title block applies. |
| **±** | **Deviation up and down** |
| **Two values** | **Upper** and **Lower** |
| **Limits** | **Largest** and **Smallest** size |
| **Fit** | a **Class**, for example H7 or g6 |

3. Press Enter or leave the field. Esc or a right click discards. The sheet shows the change while you type.

**Fits:** They exist only for distances, thicknesses and diameters. Capital letters (H7) stand for a hole, small letters (g6) for a shaft. The list orders the classes by their meaning, for example “Never smaller than”. There are no values above 500 mm.

- You can also choose the **Other part**. The card then names play (room between the two parts), transition or interference (one is a little larger than the other). This is for information only. Nothing is changed on the other part.
- Under **On the sheet** you choose whether the **Class**, the **Deviations** (the differences as numbers) or both appear.

**When rounding misleads:** The sheet rounds the dimension. If your part then no longer matches the printed number, HalfCube warns you: “Your part measures …, the sheet rounds it to …”. Click **Show …** to print more decimal places.

**Copying a tolerance to other dimensions:**

1. Click **…** and then **Copy the tolerance to other dimensions**.
2. Click the other dimensions one by one.
3. Click **Done**.

Tolerance, **Exact size** and **In brackets** replace each other. The last one chosen applies.

### 15.7.2 Threads, holes and countersinks

HalfCube writes these texts from the model. A **counterbore** or **countersink** is the widening at the start of a hole so that a screw head sinks in.

| On the sheet | Meaning |
|---|---|
| **⌀9 through, counterbore ⌀15 × 9 deep** | Hole with a cylindrical widening |
| **⌀5 through, countersink 90° to ⌀10** | Hole with a cone-shaped widening |
| **M8 – 16 deep** | Thread M8, 16 deep. The tap hole (the hole the thread is cut into) may follow. |

For a diameter dimension you set yourself, switch this on under **…** with **Full hole text**. If a text no longer certainly matches the part, a note says so. If holes of equal size are built differently, HalfCube writes only the diameter.

**Dimensioning a chamfer:** A chamfer stands on the sheet as a length and an angle, for example **2 × 45°**.

1. Click **Dimension** and then the slanted line of the chamfer. Use a view that shows it from the side.
2. At the top you can choose **Length** or **Chamfer**, both with their value. Click **Chamfer**. For round chamfers on holes and bolts there is no choice, the dimension is a chamfer right away.
3. Click where the text should go.

With the keyboard: choose the edge with Enter, go to the choice with Tab, switch to **Chamfer** with the arrow keys and place the dimension with Enter.

If the same step has several chamfers of equal size, their number stands in front: **4× 2 × 45°**. HalfCube measures every one of them on the part for this. If even one of them cannot be measured for sure, no number is written. To leave it out, clear the tick **Count equal chamfers** under **…**. If **Chamfer** is greyed out, the faces beside it are not square to each other. Measure length and angle separately then.

**Thread lines:** Straight views and sections draw the threads of threaded holes by themselves. You switch them off at the view under **…** with the tick **Show threads**. Threads that lie at a slant get no lines.

## 15.8 Visible edges, grain and notes

The group **Signs** has **Visible edge**, **Grain**, **Note** and **Draw** (Figure 269<!--abb:zeichnung-zeichen-->).

![Visible edges, grain and a note](bilder/zeichnung-zeichen.png)

**Visible edge** marks edges that are seen on the finished part, for example because an edging strip (a tape that covers the cut edge of a board) goes there.

1. Click **Visible edge**.
2. Click the edges. A second click removes the mark.
3. Press Esc.

The edges get a line of their own, and a legend explains it. In the title block, **Edges** says by itself which sides are edged, for example “Edged front and left, otherwise raw”.

**Grain** shows the direction of a wood grain or a pattern with an arrow.

1. Click **Grain**. The arrow appears on the top view, along the longer side.
2. To turn it, click the arrow and then **Turn**.
3. The bin removes it.

**Note** writes a line above the title block, for example “Ease the edges slightly”.

1. Click **Note**.
2. Type the text and press Enter.

Click a note to change it. If you empty the text, it disappears.

### 15.8.1 Note with a line

A note can point at a particular place.

1. Click **Note** and type the text.
2. Below the field, click **Attach to a line** (or press **Ctrl + Enter**).
3. Click the line the note should point at.

You drag the words and the end of the line separately. The end stays on its line. Click the note to change its text or delete it with the bin. A sheet holds at most 200 such notes. If the line disappears, HalfCube says so.

### 15.8.2 Drawing by hand: lines, centre lines and pictures

Under **Draw** you add things to the sheet by hand (Figure 270<!--abb:zeichnung-von-hand-->). What you draw here does not hang on the part. It does not change when you change the part. If a shape has to be exact or follow the part, use a sketch on the sheet (see section 15.8.4).

![Lines and a centre line by hand](bilder/zeichnung-von-hand.png)

**Line, rectangle, circle:**

1. Click **Draw** and choose the shape.
2. Click two points: start and end of the line, two opposite corners, or centre and rim of the circle.

The points snap to corners and middles. While you draw you see the size on the paper in millimetres. With the keyboard you move the pointer with the arrow keys and set the point with Enter.

Click a shape to change it. In the bar you choose **Thin** or **Wide**, **Dashed** or the bin. You drag the shape, resize it at its handles or move it with the arrow keys (1 mm, with Shift 10 mm). There is no arrow shape.

**Centre line:**

1. Click **Draw** and then **Centre line**.
2. Click a circle, or two parallel edges one after the other.

You delete a centre line by clicking it and pressing **Del**.

**Pitch circle:**

A **pitch circle** is the imagined circle on which several holes lie. It is drawn as a centre line (Figure 271<!--abb:zeichnung-lochkreis-->).

1. Click **Draw** and then **Pitch circle**.
2. Click three or more holes, in a view that shows them as circles.
3. Click **Done** or press Enter.

![A pitch circle](bilder/zeichnung-lochkreis.png)

If the holes do not lie on one circle, the hint says so at once and **Done** is grey. To delete it, click the circle and press **Del**.

**Picture:**

1. Click **Draw** and then **Picture**.
2. Click **Choose a file** (PNG or JPEG), or choose one under **Rendered pictures of the project**.

A picture that is too large is made smaller. A rendered picture shows the day it was made and does not follow the model. Drag the picture to its place. Change the size at its corner or with **Width in mm** (at least 5 mm). A sheet holds at most 20 pictures.

### 15.8.3 Geometrical tolerances, datums and surfaces

These signs tell the workshop how exact a face has to be. You only need them for parts where that matters (Figure 272<!--abb:zeichnung-form-lage-->).

| Entry under **Draw** | What it sets |
|---|---|
| **Geometrical tolerance** | A frame with an arrow. It limits, for example, how uneven or crooked something may be. |
| **Datum** | A letter with a triangle. It names the face that is measured from. |
| **Surface** | A sign with the roughness (how smooth the face has to be). |

1. Click **Draw** and choose the entry.
2. In a view, click the line the sign is to point at.
3. Fill in the card.

![A tolerance frame and a datum](bilder/zeichnung-form-lage.png)

- **Datum:** it appears at once with the next free letter. You can change it.
- **Geometrical tolerance:** under **Sign**, choose one of 14 signs, for example Flatness, Perpendicularity or Position. Enter the **Value** in the unit of the document. If needed, set **Round zone (⌀)** and up to three **Datums**. Under **Arrow points at** choose **Surface** or **Axis or middle**. For an axis a dimension has to stand there, otherwise the sign is not printed. The frame appears once sign and value are given.
- **Surface:** choose the **Process** (**any**, **material removed** or **no removal**), under **States** **Ra**, **Rz** or **free text**, and the **Roughness in µm**. Under **Form of the sign** choose **ISO 21920-1** or the **older form**.

You can drag the sign and the end of its line. If the line is gone, click **Attach again**. Until then the sign is not printed. If the line has changed, check it and click **Confirm**. If a datum is missing or a letter is used twice, HalfCube says so. A sheet holds at most 200 such signs.

### 15.8.4 Sketching on the sheet

A **sketch on the sheet** is a small sketch right on the drawing. You draw as in any sketch (see chapters 4 and 5): with snap points, **constraints** (rules such as “horizontal” or “parallel”) and dimensions. Use it to add, for example, a fitting, a cutting mark or a helper figure. The sketch never changes the part.

**Lines by hand or a sketch?**

- **Line, rectangle, circle** (see section 15.8.2) are for the quick line. They stay where you put them.
- The **sketch** is for shapes that have to be exact. It has dimensions and rules, and on a view it follows the part.

#### Starting a sketch

1. Click **Draw** and then **Sketch**.
2. Move the mouse over the sheet. A frame with a name shows where the sketch would go.
3. Click a view. The sketch is then attached to this view.
4. Or click beside it. The sketch then lies on the paper.

With the keyboard you choose the view or the paper with the arrow keys and begin with Enter.

| Where the sketch lies | What the dimensions mean | What happens to it |
|---|---|---|
| **On a view** | Lengths on the part | It moves when you move the view, and grows with the scale. |
| **On the paper** | Lengths on the paper | It stays at its place on the sheet. |

Not every view can carry a sketch. These include the pictorial and the exploded view (also a detail of one), a shortened view and a section with a bend. There a length in the sketch would not be the length on the part. If you click there, HalfCube gives the reason and the sketch goes on the paper. The page with the cut list has no sketches.

#### Drawing

The tabs **Sheet** and **Sketch** are at the top, and the sketch palette floats at the sheet. The sketch is always shown light, also in the dark design. The rest of the sheet is pale and cannot be clicked.

These tools are there:

- **Line**, **Centre line**, **Rectangle**, **Circle**, **Arc** (by 3 points or around the centre) and **Point**
- **Fillet** and **Trim** (see chapter 6)
- **Dimension** and the **constraints**, also “Add constraints automatically”

Other tools, for example polygons, splines, text, patterns or offset, are not available here. Values are plain numbers. Formulas and parameter names are not possible.

#### Using the edges of the view

In a sketch on a view you can refer to its straight edges, circles, arcs and corners. Simply click them when you set a constraint or a dimension, or snap to them while drawing. Hidden lines, cut edges, outlines of round faces and ellipses are not offered. If the view has more than 2000 edges and corners, no new ones are offered. HalfCube says so.

#### Finishing and opening again

1. Click **Finish sketch**, at the top right or in the palette.
2. One click on the finished sketch selects it. A small bar appears.
3. A double-click or **Edit** opens it again.

Adding constraints automatically on finishing works as in any sketch, if you have switched it on. If you change the sheet, the drawing or the workspace, HalfCube finishes the sketch first.

#### Look and printing the dimensions

The bar of the selected sketch has three check boxes and the bin. They always apply to the whole sketch.

| Entry | Effect | At the start |
|---|---|---|
| **Wide** | Lines as wide as a visible edge | off (thin) |
| **Dashed** | Dashed lines | off (full) |
| **Print dimensions** | The dimensions of the sketch stand on the sheet and in what is printed | off |

A dimension in a sketch only determines the sketch. It does not change the part and has no tolerance. For dimensions of the part use the **Dimension** tool (see section 15.6). If a dimension contradicts the sketch, you can create it as a **reference dimension** as in any sketch (a dimension in brackets that only shows a value).

**Construction lines**, single points and the signs of constraints are never printed. A sketch of construction lines or points only is shown pale on the screen.

#### When the part changes

A sketch on a view stays with the part. If it is attached to an edge, HalfCube calculates it again when the sheet is shown. If the edge is gone, was split or has another form (a circle became an arc), then:

- the sketch turns red and stays where it was last,
- it is not printed,
- HalfCube **never** silently attaches it to another edge.

Open the sketch, delete the constraint or dimension concerned and set it again. If the edge comes back, the sketch is valid again. An edge that a section hides or takes away does not count as lost.

#### Deleting and Undo

- To delete, select the sketch and click the bin or press **Del**. If you delete the view, its sketch goes with it.
- While the sketch is open, **Undo** goes back step by step, at most to the moment you opened it.
- After finishing, everything you did in that session is **one** step.

#### Limits

A sheet holds at most 20 sketches. A sketch holds at most 400 points, lines, circles and arcs together and 1000 constraints and dimensions, and is attached to at most 200 edges and corners. On the paper it reaches at most 2000 mm. Many arcs that are joined to each other are calculated noticeably slower than lines.

## 15.9 Title block, name and logo

Click a field in the title block to change it (Figure 273<!--abb:zeichnung-schriftfeld-->). You can change **Title**, **Material**, **Edges**, **Tolerance**, **Drawn by** and **Date**.

1. Click the field.
2. Type the new text (at most 200 characters).
3. Press Enter. Tab goes to the next field, Esc discards.

![The title block while being changed](bilder/zeichnung-schriftfeld.png)

- HalfCube fills the title with the name of the part and the material with the material of the bodies (see chapter 14). Both change with the part until you write something there yourself.
- The sheet takes date, name, tolerance and logo when it is made. They stay until you change them.
- **Automatic again** restores the value HalfCube would have filled in itself.
- If a text is too long, HalfCube says whether it will be cut off or written smaller.
- HalfCube sets **Scale**, **Dimensions**, **Format** and **Sheet** itself.
- The **tolerance** in the title block applies where nothing else is said at a dimension. Without an entry the field stays empty.

**Tolerance in the title block:** Click the field and choose one of three kinds:

- **Own text:** a sentence of yours.
- **Plus and minus:** a number in the unit of the document, for example ± 0.5.
- **ISO 2768-1:1989:** a standard grade: **f** (fine), **m** (medium), **c** (coarse) or **v** (very coarse).

**Number, mass and state** stand in a row of their own. You switch it on or off in the menu **Paper** (see section 15.3).

- **Drawing number:** a text of your own.
- **Mass:** set the tick **Show the mass from the materials**. If a part lacks a material or a volume, the field stays empty, and HalfCube says so.
- **State:** the revision, for example “A”.

**Table of changes** (Figure 274<!--abb:zeichnung-aenderungen-->):

1. Click the field **State** and then **Enter the first change**.
2. Fill in **State**, **Change**, **Date** and **Name**. HalfCube suggests the next letter.
3. **Add row** adds the next change. At the end click **Close**.

![The table of changes](bilder/zeichnung-aenderungen.png)

The state in the title block then comes from the last row. The table applies to all sheets of the drawing. It holds at most 50 rows. The sheet shows the latest 8 and then says “Older changes are in the file.”

**Revision mark:** A small triangle with the letter of a change shows on the sheet where something changed (Figure 275<!--abb:zeichnung-aenderungsmarke-->).

1. Click **Draw** and then **Revision mark**.
2. If the table has no change yet, click **Enter the first change**.
3. Choose the letter at **Row**. The last row is preset.
4. Click beside the changed spot.

![A revision mark on the sheet](bilder/zeichnung-aenderungsmarke.png)

A mark on a view moves with the view. Drag it or move it with the arrow keys. Click it to choose another row, or to delete it with the bin or **Del**. If you delete a row of the table, its marks disappear with it. A sheet holds at most 200 marks.

You set **name, logo and tolerance for all new drawings** in the settings (see section 16.15).

**A logo for one drawing only:**

1. Right-click the drawing in the browser and choose **Change logo…**, or click the logo on the sheet.
2. In the window, choose a PNG or JPEG file with **Choose picture…**.

This logo is stored in the project file. It may be at most 4 MB and at most 4000 pixels on each side.

## 15.10 Yellow and red: when the part changes

You can change the part in Design at any time. The drawing follows: views and numbers are right again as soon as you switch to the drawing. So that you miss nothing, HalfCube marks the places (Figure 276<!--abb:zeichnung-geaendert-->).

![Changed dimensions on the sheet](bilder/zeichnung-geaendert.png)

| Colour | Meaning | What you do |
|---|---|---|
| **Yellow** | The number has changed. For a hole also: depth, thread, tap hole, counterbore or countersink are different. | Check it. Click **Looks right** at the dimension, or **The new values are fine** at the top for all. |
| **Red**, dashed | The dimension has lost its edge: the edge is gone, or it was split. | Click the dimension, then **Reattach** and the new edge. Or delete the dimension. |
| **Red**, “This view no longer shows the place” | A section no longer shows the place of the dimension (see section 15.5.1). The dimension is not in the output. | Show the place again and the dimension comes back. Or delete it. |

At the top it says, for example, “The part has changed · 2 new values”. If only a view no longer shows the place of a dimension, it says “1 dimension points at a place not shown here”. The tooltip of a yellow dimension names the old value (“before …”). HalfCube never attaches a lost dimension to another edge by itself, because that could be wrong.

If you delete a place where a part stands (for example one of several equal components), the dimensions there turn red. They do not jump to another place.

**Part from file:** When you get a new state (see section 9.61), the drawing follows in the same way. Renaming and extra steps in the file do not disturb the dimensions. Changed numbers are yellow, lost dimensions red.

**A step of the model fails:** The sheet then shows the part without that step. The sheet says “Incomplete: failed steps: …”, and HalfCube warns again before the output. Fix the error in the model first.

The same applies to the cut list in yellow and red (see section 15.2.2).

New cut-outs or holes have no dimension yet. A note tells you. Choose **Automatic › Make automatic dimensions again**.

## 15.11 Output and printing

Everything that leaves the sheet goes through one window (Figure 277<!--abb:zeichnung-ausgeben-->).

1. Click **Output** at the right of the toolbar.
2. On the left, choose what you need.
3. Look at the preview on the right and read the notes.
4. Click **Save…** or **Print…**.

| Choice | What for |
|---|---|
| **PDF** | To look at, send and print |
| **DXF, whole sheet** | With dimensions, to go on drawing in another CAD program |
| **DXF, outline only** | One view at full size, for laser and router |
| **SVG** | For graphics programs and web pages |
| **PNG** | As a picture, for example for a message |
| **Print** | On paper |

![The window “Output”](bilder/zeichnung-ausgeben.png)

With **PDF**, after saving the buttons are **Open**, **Show folder** and **Done**. If the drawing changes while the window is open, HalfCube calculates again.

The PDF has each page in the size of its paper, with sharp lines at any magnification.

**How to print a PDF true to scale:**

1. Open the PDF in your PDF program and choose **Print**.
2. Set the size to **Actual size** (100 %). Not “Fit to page”.
3. After printing, measure the check line. It must be exactly 50 mm long. Then the scale is right.

The line stands at the bottom left. If the sheet has **Zones in the margin**, it stands upright in the left margin.

> [!NOTE]
> As file information the PDF holds only the title, the name from the title block and HalfCube. It contains no paths and no file date. Whatever stands in the title block can be read by everyone who gets the PDF.

### 15.11.1 All sheets at once

If the drawing has several sheets, the window has the tick **All … sheets**. It is set for **PDF** and **Print**, and not set for **DXF, whole sheet**, **SVG** and **PNG**. HalfCube calculates one sheet after the other. In the preview you page with **Previous page** and **Next page**.

A PDF stays one single file. With DXF, SVG and PNG you get one file per sheet:

1. Choose one folder. The files are named after their sheet, for example “… Sheet 2”.
2. If a file is there already, HalfCube asks. Click **Replace** if the old one may go.

**Stop** cancels. The window then says how many files are saved already. A file that cannot be saved is given by name.

If a sheet could not be calculated, it is named with the reason in the window and **is missing in the output**. This also goes for a sheet whose part is deleted or hidden. Read these notes before saving.

### 15.11.2 DXF, outline only (for a laser or router)

A section with a bend cannot be saved as an outline. Choose another view.

**DXF** is a common file format for lines that lasers and routers read. **DXF, outline only** always saves **one** view at full size (Figure 278<!--abb:zeichnung-kontur-->).

1. Show the sheet with the view. Click the view if you like.
2. Click **Output** and choose **DXF, outline only**.
3. Under **View**, choose the right one.
4. Read size and notes.
5. Click **Save…**.

![Saving an outline](bilder/zeichnung-kontur.png)

- The numbers are **millimetres** (“Unit: mm”). The format itself has no unit, so choose mm when you import it.
- The file holds **no frame, no dimensions**, no hatching and no centre lines.
- **Include hidden lines** and **Include smooth edges** are off at first. Turn on the smooth edges if holes with a rounded rim are missing.
- A shortened view is written **in full**. A detail is cut off at its circle.
- Ellipses and free curves become many short straight pieces (deviating by at most 0.01 mm).
- The parts list cannot be saved this way.

> [!WARNING]
> Check every file in your machine's program before you cut. Look especially at the size and at open outlines.

### 15.11.3 DXF, whole sheet

The fill of a shaded pictorial view is not in the file.

This file holds the sheet as it looks, to go on drawing in another CAD program.

- Dimensions are real dimensions. Every kind of line has its own layer (a level you can show and hide).
- **Plain lines and text only:** dimensions and hatching become plain lines. This helps with programs that leave out dimensions.
- Pictures, the logo too, are not in the file.

### 15.11.4 SVG and PNG

- **SVG** is a drawing made of lines that stays sharp at any size.
- **PNG** is a picture made of dots. Choose the **Resolution**: 150, 300 or 600 dpi (dots per inch). The higher, the sharper and larger. A choice that is too large is grey.

### 15.11.5 Printing

1. Click **Output** and choose **Print**.
2. If the sheet is larger than your printer paper, choose **A4** or **Letter** under **Paper**, then a kind under **Pages**:

| Pages | What happens |
|---|---|
| **Actual size** | Each sheet goes on paper of its own size. Leave 100 % in the print window. |
| **Shared out** | The sheet is spread over several pages at actual size, with 10 mm to glue them. The pages are called, for example, A1 and A2. Empty pages are left out. |
| **Reduced** | The sheet fits on one page. The scale does not hold any more. The foot of the page says so too. |

3. Click **Print…**.
4. With **Shared out**, check the line at the bottom of each page. It must be 100 mm long.

![Printing a large sheet](bilder/zeichnung-drucken.png)

If printing does not work, click **Save as PDF and open** and print the PDF.

## 15.12 Projection: Europe or USA

Where the top view lies in relation to the front view differs between countries. The **projection** decides this. A small sign in the title block shows which one applies.

| Choice | Meaning |
|---|---|
| **Europe** (default) | First angle: the top view lies below the front view. |
| **USA** | Third angle: the top view lies above the front view. |

**How to change it** (Figure 280<!--abb:zeichnung-projektion-->):

1. Open **Document settings** in the browser.
2. In the row **Projection**, choose **Europe** or **USA**.

The choice applies to all drawings of the document and is saved in the project file. Undo brings the old one back.

![The projection in the document settings](bilder/zeichnung-projektion.png)

## 15.13 Notes and error messages

If something on the sheet is not quite right, “1 note” or “2 notes” appears at the top. Click it to read the list.

| Note | What you do |
|---|---|
| A cut-out does not say how deep it is | Write the depth on the sheet as a note. |
| A tolerance or fit does not suit the dimension, or rounding misleads | Click the dimension and check the tolerance (see section 15.7.1). |
| A hole text or a thread does not certainly match the part | Compare the text with the part (see section 15.7.2). |
| A material or volume is missing for the mass | Assign the material (see chapter 14). |
| A half section is not symmetrical | Use a full section if the halves differ. |
| A broken-out section hits nothing, overlaps or has no depth | Draw it again or change the depth. |
| A slanted face or a centre line has lost its place | Delete it and set it again. |
| A sign is not printed | Click it and attach it again, or set the missing dimension (see section 15.8.3). |
| A sketch is red or is not printed | Open it and set the link again, or repair the body in the model (see section 15.8.4). |
| A view can no longer carry a sketch | Show the view whole or straight again. The sketch is still there. |
| Failed steps | Fix the error in the model. |
| Dimensions lie on each other | Choose a larger paper or a smaller scale, or drag the dimensions apart. |
| Not everything fits on the sheet | Choose a larger paper or a smaller scale. |
| Meshes from STL or 3MF are missing | Mesh bodies have no exact edges and are not drawn. |
| Short pieces of lines can be wrong or missing | Compare these places with the part. |
| The calculation took too long or there are too many faces | Draw one component only, or hide bodies and make a new drawing. |
| A part is missing in the section because its shape could not be cut at this line | Move the cutting line a little. |
| A cut face could not be hatched | Check that place, or move the line. A sheet holds only a certain amount of hatching: with very many faces, draw one component only. |
| The view a section or detail is taken from is not on the sheet | Set the tick of that view in the menu **Views**. |
| A part has no sheet of its own | Click **Make a sheet** (see section 15.2.2). |
| There is no free place for a letter | Move the view or change the letter. |
| The place a line or circle hung on is gone | Check the section or detail. |
| Something lies in the piece left out of a shortened view | Show the view in full again. |
| No room for a number, or a part is visible in no view | Drag other numbers away, use a larger paper, or leave the part without a number. |
| Numbers overlap or lie off the sheet | Drag them to free places. |

An error message has a button **Copy** and a code that starts with `HC-DRAWING-` (see section 21.6 for reporting). While HalfCube calculates, a card shows the progress. **Cancel** stops it.

If the sheet itself cannot be displayed, a card with the code `HC-DRAWING-INTERNAL` appears in its place. The rest of the program goes on, and your work is kept. Click **Try again** or **Back to Design**.

## 15.14 Drawings in the browser

The browser has the node **Drawings** with their number.

- A click on a drawing opens it.
- The **plus** at the node makes a new drawing of the active part.
- **F2** renames, **Del** deletes. HalfCube asks before deleting.
- With the right mouse button: **Open**, **Rename**, **Change logo…**, **Delete**.
- Under each drawing are its views. The **eye** hides or shows a view (key V). Del on a view takes it off the sheet; if it has dimensions, HalfCube asks first.

Every change on the sheet is one step for Undo. Drawings are part of the project file (see chapter 20). If you insert parts from another file, their drawings do not come along.

## 15.15 What the drawing cannot do yet

- Not every part is dimensioned completely by itself. Check the sheet before you pass it on.
- Sections and details get no automatic dimensions and no centre lines. You can set centre lines yourself.
- Hidden parts get no number at the picture. Numbers stand only at ordinary views and at the pictorial view.
- Mirrored parts count as different parts. Equal shapes that are built differently can also be listed apart.
- Only you choose which parts are not cut. HalfCube does not recognise screws or dowels.
- Thickness with one click works only on a flat face seen straight from the front.
- Lines, rectangles and circles drawn by hand do not follow the part. There is no arrow shape.
- A sketch on the sheet has only lines, circles, arcs and points, no formulas, and never changes the part.
- A section has at most one bend, and a straight section cannot get one later. No dimension reaches over the bend.
- At a section with a bend, half section, step, shortening, detail and hole table are not possible. Your own centre lines only go before the bend.
- Shading works only for the pictorial and the exploded view. Transparent parts are drawn opaque, only the base colour counts, and DXF has no fill.
- There is only one template. It does not apply to sheets you add to an existing drawing.
- **DXF, outline only** saves one view without frame and dimensions. Pictures are missing in every DXF file.
- On freely shaped faces short pieces of lines can be wrong or missing.
- Very large or convoluted models take a long time. HalfCube calculates at most 60 seconds per view and then stops with a message.
- Mesh bodies (STL, 3MF, OBJ) are not drawn and not cut.
- Bodies that were hidden when the drawing was made are missing on this sheet for good. Show them and make a new drawing.
- A document holds at most 100 drawings, a drawing at most 200 sheets. A sheet holds at most 12 views, 1000 dimensions and 20 notes.
- Drawings exist only in the program, not in the browser demo.

# 16 Settings

In the **Settings** you adapt HalfCube to yourself and to your computer: colours, language, how the 3D view responds, how sketches look, graphics quality and updates. All of these settings live here and nowhere else. The work area has no settings. There you only work.

This chapter goes through the window tab by tab. For every setting it says what it does, which choices there are, how it is preset (the **default**) and when it takes effect.

## 16.1 Opening the settings and how they apply

**To open the settings:**

1. Click the gear at the top of the title bar. Its tooltip reads “Settings”.
2. The “Settings” window opens on the tab **Display**. A **tab** is one page of the window that you choose by its name at the top.
3. Click another tab name to switch pages.

The tab **Display** has two pages, **Colour theme** and **Lines**, which you choose below the row of tabs. The window keeps one size on every tab and page; a longer page scrolls inside it.

**To close the window:**

- Click the **cross** at the top right of the window, or
- press **Esc**, or
- click the area outside the window.

While the window is open, you cannot use the main window behind it.

The window has ten tabs:

| Tab | What it is for | Section |
|---|---|---|
| **Display** | Two pages: **Colour theme** (colour theme, light or dark, language, timeline, axis labels, arrangement of the panels) and **Lines** (colour, weight and dash style of every line type) | 16.2 to 16.8 |
| **3D view** | Start values for body display, projection and grid | 16.9 |
| **Graphics** | Quality level, light and shadow, smoothing, display accuracy | Chapter 17 |
| **Navigation** | Input device, mouse buttons, orbit point, kind of orbit, zoom direction | 16.10 |
| **Sketch** | Highlight of closed areas, colour, input fields | 16.11 |
| **Drawings** | Name, logo and tolerance for the title block of new drawings | 16.15 |
| **Keyboard** | Which key starts which command, preset “HalfCube” or “Fusion-like” | 16.13 |
| **Printing** | Slicer, mesh quality and cache folder for **3D print** | Section 14.10 |
| **Help** | Cards and clips at the tools, start the introduction again | 16.14 |
| **Updates** | How often HalfCube checks for updates, channel and version | Section 19.4 |

**When a setting takes effect:**

- A setting applies **at once** when you change it. You do not have to confirm anything.
- HalfCube also **stores** it at once. There is no “Save” button and no “OK”. Your settings are still there at the next start.
- The **start values** are the exception. They decide what a new window begins with, for example at the next start of HalfCube. They do not change the window you have open. You switch that window with the view bar at the bottom of the view (see section 10.3). Start values exist on the tabs “3D view” and “Navigation”. For every setting in this chapter it says whether it applies at once or is a start value.

> [!NOTE]
> The settings belong to your HalfCube on this computer. They are not part of your documents. A project file that you pass on does not carry them. Only the unit of length (see section 20.4) and the mass unit (see section 14.6) belong to the document.
>
> HalfCube stores the settings in the file `settings.sqlite` in the data folder `%APPDATA%\HalfCube`. They stay on updates and also on uninstall, as long as you leave the box **Also remove settings** unticked there (see section 18.4). If you install HalfCube again, they are then back (see section 20.9).

## 16.2 Display: Colour theme

A **colour theme** sets the colours of the whole program: interface, view, sketch and lines. Layout and font stay the same in every theme.

**To choose a colour theme:**

1. Open the settings. You are on the tab **Display**.
2. In the row **Colour theme**, click a name in the list.
3. The whole program changes its colours at once.

Figure 281<!--abb:einstellungen-darstellung--> shows the tab with the list of colour themes.

![Settings, “Display” tab: choosing the colour theme](bilder/einstellungen-darstellung.png)

Three small colour chips stand in front of every name. They show what the theme looks like: background, main colour and an accent colour. The chips follow whether you have chosen light or dark (see section 16.3).

- **Choices:** Precision, Sketch → Body, Graphite, Blueprint, High contrast, Colour-safe, Dusk.
- **Default:** Precision.
- **Effect:** applies at once.

Every theme comes in a light and a dark version.

> [!TIP]
> **High contrast** is meant for especially good legibility, **Colour-safe** for people who tell some colours apart poorly. Try them: you see the effect at once and can switch back at any time.

## 16.3 Display: Light or dark

Here you choose whether HalfCube works on a light or a dark background. The choice applies to the colour theme you have chosen.

**To switch:**

1. Open the settings, tab **Display**.
2. In the row **Light or dark**, click **Light** or **Dark**.

- **Choices:** Light, Dark.
- **Default:** At the first start, the choice you made in the setup applies. If the setup left no choice, the setting of your system applies (light or dark mode of Windows).
- **Effect:** applies at once.

## 16.4 Display: Language

HalfCube is available in German, English, Spanish, French, Italian and Russian. The language applies to all texts in the program.

**To change the language:**

1. Open the settings, tab **Display**.
2. In the row **Language**, click the language you want. The names stand one below the other in a list.

- **Choices:** Deutsch, English.
- **Default:** At the first start, the language from the setup applies. Otherwise the first language of your system applies, if HalfCube offers it. If HalfCube does not offer it, English applies.
- **Effect:** applies at once. You do not have to restart HalfCube.

Every language stands in the list under its own name, for example “Español” and “Русский”. Figure 282<!--abb:einstellungen-sprache--> shows the row with all six languages.

![The row “Language” with the six languages](bilder/einstellungen-sprache.png)

**Manual, clips and news texts:** The manual, the short videos, the list of changes, the overview **What can HalfCube do?** and the notes on the bundled components exist in German and in English. With German, HalfCube shows the German version. With any other language, it shows the English one.

> [!NOTE]
> The translations into Spanish, French, Italian and Russian were made without native speakers. Some words may sound clumsy or be wrong. Corrections are welcome. Write them as an issue at `github.com/sushiflux/HalfCube/issues`. The folder `docs/uebersetzung` in the project explains how the translations are built.


### Interface size

Here you decide how large HalfCube is drawn **on top of the Windows scale**. The setting is in the tab **Display**, above the row **Timeline**.

**To set the size:**

1. Open the settings, tab **Display**.
2. In the row **Interface size**, click **90 %**, **100 %**, **110 %**, **125 %** or **150 %**.

- **Choices:** 90 %, 100 %, 110 %, 125 %, 150 %.
- **Default:** 100 %.
- **Effect:** applies at once and is saved.

Everything grows together: text, symbols, buttons, spacing, dialogs, menus, hints, the timeline, the title row and the windows of the panels you have pulled out of the main window. In the 3D view the section of the model stays the same and the picture stays sharp; its labels and dimension fields grow with it. Pointing, dragging and docking hit exactly the place under the mouse pointer at every size.

**Small windows:** If the window is too small for the chosen size, the next smaller one applies, at which everything stays reachable, above all the settings. The row says so (“The window is too small for 150 %, so 125 % applies for now.”). If you enlarge the window, the chosen size applies again.

> [!NOTE]
> The keys **Ctrl + Plus**, **Ctrl + Minus** and **Ctrl + mouse wheel** do not change the size. The window frame with the buttons at the top right is drawn by Windows and only follows the Windows scale. Everything below it, including HalfCube’s own title row, follows this setting.

## 16.5 Display: Timeline

The **timeline** at the bottom of the window shows the steps of your model (see section 9.10). Here you decide whether the steps carry only a symbol or their name as well, and whether grouped steps appear as strips.

**To set the timeline:**

1. Open the settings, tab **Display**.
2. In the row **Timeline**, click **Icons only** or **With names**.

- **Choices:** Icons only, With names.
- **Default:** Icons only.
- **Effect:** applies at once.

“Icons only” needs little room. “With names” writes the name of every step next to its symbol, for example “Sketch1”.

**Show groups in the timeline:**

1. Open the settings, tab **Display**.
2. In the row **Show groups in the timeline**, switch the toggle on or off.

- **Choices:** On, Off.
- **Default:** Off.
- **Effect:** applies at once.

With **Off** all steps stand alone in one row, the grouped ones too. With **On** grouped steps appear as strips with names (see section 9.11, “Grouping steps”). The groups themselves stay in the document and come back unchanged when you switch this on, including whether they were folded or unfolded. If you make a group with **Ctrl + G** or the menu, HalfCube switches the display on and says so in the status bar. The **plus** on a sketch is not a group and does not depend on this setting.

**Band of the active component:**

1. Open the settings, tab **Display**.
2. In the row **Band of the active component**, click **In its colour** or **Uniform**.

- **Choices:** In its colour, Uniform.
- **Default:** In its colour.
- **Effect:** applies at once.

The band is the background of the active component in the browser (see section 9.52). **In its colour** tints it slightly in the colour of the component. **Uniform** shows the same background for every component. The line at the left always has the colour of the component.

## 16.6 Display: Axis labels

The **axes** are the three directions X, Y and Z that HalfCube uses to orient itself in space. Two places label them: the **axis navigator** in the view (see section 10.5) and the **origin axes** that start at the origin (see section 10.11). This setting applies to both.

**To set the labels:**

1. Open the settings, tab **Display**.
2. In the row **Axis labels**, click **View initials** or **X, Y, Z**.

- **Choices:** View initials, X, Y, Z.
- **Default:** View initials.
- **Effect:** applies at once.

What you see for each choice:

| Choice | Axis navigator | Origin axes |
|---|---|---|
| **View initials** | The initials of the views: T (Top), Bk (Back), R (Right) | The direction words Right, Back, Top |
| **X, Y, Z** | X, Y, Z | X, Y, Z |

In the German version the view initials are O (Oben), H (Hinten) and R (Rechts), and the direction words are Rechts, Hinten and Oben.

## 16.7 Display: Arrangement of the panels

Where the browser and the sketch palette stand, you decide in the window itself by moving them (see section 3.8). In the settings you only reset this arrangement.

**To reset the arrangement:**

1. Open the settings, tab **Display**.
2. In the row **Arrangement of the panels**, click **Reset arrangement**.

Afterwards the browser stands on the left again at its width from the start, and the sketch palette stands below the axis navigator again. If a panel lies in a window of its own, that window closes and the panel comes back into the program window. While everything is at this place, the button is greyed out. The line below the button says whether the arrangement is changed.

- **Default:** Browser on the left, sketch palette below the axis navigator.
- **Effect:** applies at once.

## 16.8 Display: Lines

On the page **Lines** you set every line type of the 3D view and the sketch yourself: its **colour**, its **weight** and, where allowed, its **dash style**. What you set applies to the colour theme that is chosen now, and separately to **Light** and **Dark**. The other colour themes keep their values.

**To open the page:**

1. Open the settings, tab **Display**.
2. Below the row of tabs there are two sub-tabs: **Colour theme** and **Lines**. Click **Lines**.

Figure 283<!--abb:einstellungen-linien--> shows the page with the line type “Body edges” chosen.

![Settings, tab “Display”, page “Lines”: on the left the list of line types, on the right the chosen line type with preview, light and dark, colour and line](bilder/einstellungen-linien.png)

**What the page shows:**

- **At the top** it says what you are editing, for example “You are editing Precision · Light”. Next to it you choose whether you edit the values for **Light** or **Dark**. The program window itself stays as you chose it in section 16.3. On the right it says whether all line types have enough contrast, and there is the button **Reset all**.
- **On the left** is the list of line types in five groups. A small square before each name shows the colour. A line type you changed says **changed**. A line type with too little contrast has a warning sign. The up and down arrow keys move through the list.
- **On the right** is everything about the chosen line type: a small sample scene and a sample sketch in which the chosen line type is drawn strongly and all others faintly, the values for **Light** and **Dark** side by side, the colour, the line and a note on the contrast.

The line types of the list:

| Group | Line types |
|---|---|
| **Bodies** | Body edges, Silhouette edges, Hidden edges, Isocurves U, Isocurves V |
| **Grid and origin** | Grid, major lines; Grid, minor lines; Origin axis X, Y and Z; Origin planes |
| **Construction geometry** | Planes, axes, points |
| **Selection and messages** | Selection highlight, Hover highlight, Error |
| **Sketch** | Sketch line under-constrained, fully constrained and over-constrained; Construction line; Centre line; Dimension line; Dimension text; Constraint symbols; Projected geometry; Profile fill |

**To change a line type:**

1. Click the line type on the left, for example **Body edges**.
2. Choose **Light** or **Dark** at the top or on one of the two cards. The card you edit has a frame and says “being edited”.
3. Choose the **colour**: click one of the theme's colour squares, or set it with the sliders for hue, saturation and brightness, or type it as a hex value, for example `#FF00FF`. The first square with the arrow takes the default colour.
4. Set the **weight** with the slider or type it into the field next to it, from 0.5 to 6 pixels.
5. If the line type has a fill (origin planes, planes, selection, hover, profile fill), you also set the **opacity**, from 0 to 100 percent.
6. Choose the **dash style** if the line type has a choice.

The 3D view behind the window and the preview change at once. HalfCube stores the values by itself shortly afterwards.

**Dash style:**

Only line types whose dash style means nothing else have a choice: Hidden edges, Isocurves, Construction line, Centre line and Projected geometry. For all others the page shows the dash style with a lock and says why it is fixed:

- **Sketch lines** are always solid, because a dashed line reads as a construction line.
- **Dimension lines** and the **edges of bodies** are always solid.
- The **grid** is always drawn solid.
- For **origin axes**, **origin planes**, **construction geometry**, **highlights** and **error** the colour theme sets the dash style. The theme **Colour-safe** uses it to tell axes and highlights apart without colour.
- **Dimension text**, **constraint symbols** and **profile fill** have no dash style. Dimension text and profile fill have no weight either.

**Contrast:**

A line needs a contrast of at least **3 : 1** against the background of the view, otherwise it is hard to see. Below the line settings the page always says how high the contrast of the chosen colour is. Below 3 : 1 the note changes its colour, the line type gets a warning sign in the list, and the top says how many line types are affected. **Use the default** sets the colour back to the theme's. You may keep the colour all the same: the warning stops you from nothing.

**Resetting:**

- **One line type:** click the arrow at the top right next to its name. It is greyed out while the line type matches the default.
- **All line types:** click **Reset all** at the top. HalfCube asks first. Only the line types of the colour theme and mode shown at the top are reset, for example “Precision · Light”. The values for the other mode and for the other colour themes stay. The reset cannot be undone.

- **Default:** the values of the colour theme.
- **Effect:** applies at once.

> [!NOTE]
> A colour of your own for **Sketch line, fully constrained** applies to both choices of the setting **Colour for fully constrained** (see section 16.11), green and blue. The band or the area of a closed area takes the colour of its sketch line.

> [!TIP]
> In the command search (see section 10.13) you find every line type by its name and by words such as “line”, “edge” or “grid”. A click opens this page with the line type.

## 16.9 Tab “3D view” (body display, projection, grid)

On this tab you set how the 3D view **begins**. The first three settings are **start values**: they apply to new windows and to the next start. The fourth, **Measure: look**, applies at once. They do not change the window you have open. You switch that with the view bar at the bottom of the view (see sections 10.7 to 10.10). A note under the settings reminds you of this.

**Body display**

This is how a body looks: shaded (with faces) or as a wireframe (lines only), with or without edges. Section 10.8 explains what the six kinds show.

**To set the start value:**

1. Open the settings and switch to the tab **3D view**.
2. In the row **Body display**, click one of the six kinds.

- **Choices:** Shaded, Shaded with hidden edges, Shaded with visible edges, Wireframe, Wireframe with hidden edges, Wireframe, visible edges only.
- **Default:** Shaded with visible edges.
- **Effect:** start value for new windows and the next start.

**Projection**

The **projection** decides how HalfCube brings space onto the screen. **Orthographic** always shows parallel edges as parallel, without foreshortening. **Perspective** shows parts in the distance smaller, as the eye sees them. Section 10.10 has more.

1. In the row **Projection**, click **Orthographic** or **Perspective**.

- **Choices:** Orthographic, Perspective.
- **Default:** Orthographic.
- **Effect:** start value for new windows and the next start.

**Grid**

The **grid** is the net of lines in the 3D view (see section 10.9).

1. In the row **Grid**, switch the switch to **On** or **Off**.

- **Choices:** On, Off.
- **Default:** On.
- **Effect:** start value for new windows and the next start.

**Measure: look**

Here you set how the tool **Measure** shows its result in the 3D view (see section 13.5).

1. In the row **Measure: look**, click one of the three choices.

- **Choices:** Ruler, Dimension line, Card on a leader line.
- **Default:** Ruler.
- **Effect:** applies at once.

Figure 284<!--abb:einstellungen-3d-ansicht--> shows the tab, scrolled down to its last row. The row **Measure: look** is framed in orange.

![Settings, tab “3D view”, scrolled down to the row “Measure: look” with its three choices](bilder/einstellungen-3d-ansicht.png)

## 16.10 Tab “Navigation” (input device, mouse buttons, orbit point, kind of orbit, zoom direction)

To **navigate** means to move the view: orbit, pan and zoom. On this tab you set how that works with your device. Figure 285<!--abb:einstellungen-navigation--> shows the tab.

![Settings, “Navigation” tab](bilder/einstellungen-navigation.png)

Sections 10.1 and 10.2 describe the movements themselves.

**Input device**

Here you tell HalfCube what you work with. Under the choice, a help text matches the option you have chosen.

1. Open the settings and switch to the tab **Navigation**.
2. In the row **Input device**, click **Mouse** or **Touchpad**.

| Choice | How you move the view |
|---|---|
| **Mouse** | Shift and the middle mouse button orbits the view. The middle mouse button pans it. The wheel zooms. If you have chosen your own mouse buttons, the help text names those. |
| **Touchpad** | Swiping with two fingers orbits the view. With the Shift key held, the swipe pans it. Pinching and spreading zooms. |

- **Default:** Mouse.
- **Effect:** applies at once.

**Orbit, Pan and Ring menu (your own mouse buttons)**

In these three rows you choose which mouse button orbits the view, which one pans it and which one opens the ring menu. A mouse button alone is enough, or you hold a key with it. The field shows what applies now, for example **Shift + middle mouse button**.

**How to record a combination:**

1. In the row, for example **Orbit**, click **Change**. The field now says “Hold a key and press a mouse button …”.
2. Hold the key you want with it: Shift, Ctrl, Alt, Alt Gr or, for example, a letter. If you want no key, leave this step out.
3. Press the mouse button in the field. The combination applies at once.

**Esc** cancels, the old combination stays.

**Without recording:** Below the field there are two choice fields, **Hold with it** and **Mouse button**. They set the same thing, also with the keyboard alone.

**Resetting:** The button with the backward arrow sets the row to its default.

**If something is in use already,** HalfCube says what is there. It never overwrites anything without asking.

| You choose | What happens |
|---|---|
| A combination one of the other rows has | HalfCube asks. **Swap** gives the other row the combination you had. **Cancel** changes nothing. |
| Ctrl or Shift with the left mouse button | HalfCube asks. A click still changes the selection after that. Only dragging then moves the view. |
| Alt Gr with a mouse button | HalfCube asks. The bodies are then see-through while you move the view (see section 10.8). |
| The back or the forward button of the mouse | HalfCube asks. The previous and the next view then work with the keyboard only. |
| A letter that starts a command | HalfCube asks and names the command. While the letter belongs to the mouse, it does not start the command. |
| The left mouse button alone | Does not work. You select and draw with it. |
| Space bar, digits, Esc, Enter, arrow keys and other fixed keys | Do not work. The row gives the reason. |

- **Default:** Orbit **Shift + middle mouse button**, Pan **middle mouse button**, Ring menu **right mouse button**.
- **Effect:** applies at once, in every view and in the sketch as well.

> [!NOTE]
> A letter as the held key has no effect while you type into a field. Click into the view first. A short click with the right mouse button always opens the context menu, whatever you choose here.

**Orbit point**

When you orbit, the view turns around a point, the **orbit point**. Here you decide where it lies.

1. In the row **Orbit point**, click one of the three choices.

- **Adapts:** While the whole part is in sight, orbiting turns around its middle. Otherwise it turns around the spot under the pointer.
- **Under the pointer:** Orbiting always turns around the spot on the body that you point at when you start.
- **View centre:** Orbiting turns around the centre of the view.
- **Default:** Adapts. If you had switched off “Orbit around the point under the pointer” in an earlier version, **View centre** still applies.
- **Effect:** applies at once.

**Kind of orbit**

Here you choose how the view behaves while you orbit. The menu at the arrow next to the “Orbit” button in the view bar offers the same choice (see section 10.4).

1. In the row **Kind of orbit**, click **Free orbit** or **Orbit with a fixed up axis**.

- **Free orbit:** In any direction, also upside down.
- **Orbit with a fixed up axis:** The **up axis** is the vertical axis (Z). It stays vertical and the horizon stays level. The view does not tilt sideways.
- **Default:** Orbit with a fixed up axis.
- **Effect:** start value for new windows. The view bar switches only the open window.

**Mouse wheel zoom direction**

1. In the row **Mouse wheel zoom direction**, click **Wheel down: zoom out** or **Wheel down: zoom in**.

- **Default:** Wheel down: zoom out.
- **Effect:** applies at once.

Under the settings stands the note: “The input device, the mouse buttons and the orbit point apply at once. The kind of orbit applies to new windows; the view bar only switches the open window.”

## 16.11 Tab “Sketch” (highlighting areas, colour, input fields, constraints)

These four settings change how sketches look, how you enter values in the sketch and whether HalfCube sets constraints when you finish. They take effect as soon as a sketch is open, and they apply **at once**.

**Highlight of closed areas**

A sketch is **fully defined** when nothing in it can move freely any more (see section 5.1). HalfCube highlights a closed area that is fully defined in colour (see section 5.9). Here you choose how.

1. Open the settings and switch to the tab **Sketch**.
2. In the row **Highlight of closed areas**, click **Inner band** or **Full area**.

- **Inner band:** A narrow band just inside the edge of the area. The area itself stays empty.
- **Full area:** The whole area is filled in a muted tone.
- **Default:** Inner band.
- **Effect:** applies at once.

**Colour for fully constrained**

This is the colour in which HalfCube shows a fully defined sketch: the lines and the band or area.

1. In the row **Colour for fully constrained**, click **Green** or **Blue**.

- **Default:** Green. In the light colour theme **Colour-safe** it is blue, because there green and the red of an under-constrained sketch look too much alike with red-green colour blindness. The row always shows the colour that applies right now. A choice you made yourself stays in every theme.
- **Effect:** applies at once.

> [!TIP]
> Choose **Blue** if you tell green apart poorly from other colours.

**Input fields**

When you type a value while drawing or dimensioning, it appears in a field at the geometry (see sections 4.5 and 5.2). Here you choose how that field looks.

1. In the row **Input fields**, click **Dimension line (default)** or **Label**.

- **Dimension line:** The value sits on a dimension line that HalfCube draws at the geometry.
- **Label:** The value stands in a field that a thin leader line connects to the geometry.
- **Default:** Dimension line.
- **Effect:** applies at once, for values you type while drawing or dimensioning.

**Add constraints automatically when finishing**

If this setting is on, HalfCube runs the command **Add constraints automatically** whenever you finish a sketch (see section 5.5 and Figure 286<!--abb:skizze-abhaengigkeit-automatisch-einstellung-->). The row is framed in orange there.

1. In the row **Add constraints automatically when finishing**, click the switch. It shows **Off** or **On**.

![The setting “Add constraints automatically when finishing”](bilder/skizze-abhaengigkeit-automatisch-einstellung.png)

- **On:** When you finish, fitting constraints are set, for example horizontal and perpendicular. They are a step of their own for Undo that you can take back after finishing. If a value field is open when you finish, for example a dimension you are still typing, the constraints belong to the Undo step of that entry. The status line says, for example, “Sketch finished. 3 constraints added automatically.”
- **Off:** HalfCube sets nothing by itself. You set the constraints yourself, for example with the menu entry **Add constraints automatically**.
- **Default:** Off.
- **Effect:** applies at once, the next time you finish a sketch. If the command does not work (the engine does not answer, nothing fits), the sketch is finished anyway.

Under the settings stands the note: “Applies to sketching as soon as a sketch is open.”

## 16.12 The tabs “Graphics” and “Updates”

Two tabs have a chapter of their own:

- The tab **Graphics** decides how nicely and how fast the 3D view is drawn. It is described in chapter 17.
- The tab **Updates** decides how often HalfCube looks for new versions. It is described in section 19.4.
- The tab **Graphics** also holds the row **Remembered calculations**. It shows how much space HalfCube keeps for faster opening and deletes it with **Empty**. It is in section 17.6.

## 16.13 The tab “Keyboard” (keys for commands, preset)

On this tab you decide which key starts which command. Every command of the toolbar can get a key of its own, in the tab **Body** as well as in a sketch, and so can the keys of selecting and of the command search. For the animation there is the group **Animation** with **Play or pause** (key P). A change applies **at once** and is stored, also across a restart.

Figure 287<!--abb:einstellungen-tastatur--> shows the tab with the preset **Fusion-like**. Below **Hole** is the question that appears when the key you want already belongs to another command.

![The tab “Keyboard” with the preset “Fusion-like” and the question for a key that is taken](bilder/einstellungen-tastatur.png)

**The preset**

At the top you choose one of two presets:

- **HalfCube** (default): for example E for **Extrude**, S for the command search and, in an open sketch, the letters L, R, C, D, A, P, B, T, O, M, F and J for the most used drawing and modify tools (the list is in section 23.1). All other commands have no key; you can assign one here yourself.
- **Fusion-like:** the same keys plus keys that users of Autodesk Fusion know, for the commands HalfCube has:

| Key | Command | Where |
|---|---|---|
| H | **Hole** | 3D |
| Q | **Press/Pull** | 3D |
| F | **Fillet** | 3D |
| M | **Move/Copy** | 3D |
| I | **Measure** | 3D |

Your own changes stay when you switch the preset. If one of your own changes already uses a key that the new preset gives to another command, that key stays free for the other command. The line above the list then names the keys of the preset that stayed free.

Below the choice is the notice: “Autodesk Fusion is a trademark of Autodesk, Inc. HalfCube is not affiliated with Autodesk.”

**Searching and filtering**

- Type the start of a word of the name into the search field, for example “cop” for **Move/Copy**, or a key, for example “Ctrl” or “E”.
- **All** shows every command, **Changed** only the commands with an own change, **No key** only the commands without a key.

Every row shows the symbol, the name, where the key works, and the key. **3D** means: in the 3D view while no sketch is open. **Sketch** means: while a sketch is open. **Everywhere** means: in both. A row with an own change carries the mark **changed**.

**How to give a command a key:**

1. Open the settings and change to the tab **Keyboard**.
2. In the row of the command, click the key or **no key**. It now reads “Press a key …”.
3. Press the key, alone or together with **Ctrl** or **Shift**. The key applies at once.

- **Esc** cancels. The old key stays.
- A key with **Shift** is a key of its own: **F** and **Shift + F** can start different commands.
- A letter is the letter printed on the key. On a German keyboard, **Z** is the key with the Z on it.
- If you press a fixed key, for example the Space bar, the line above the list says why it cannot be used. The recording goes on: press another key or **Esc**.
- While the row waits for a key, no key starts a command.

**When the key is already taken**

If the key already belongs to another command that works in the same place, HalfCube overwrites nothing. A question with three buttons appears below the row:

| Button | What happens |
|---|---|
| **Take key away** | The other command then has no key, your command gets it. |
| **Swap** | The other command gets the key your command had. Only when your command has a key and that key does not clash with a third command. |
| **Cancel** | Nothing changes. |

A command in 3D and a command in a sketch may have the same key, because they never work at the same time.

**Fixed keys**

At the end of the list, with a lock, are the keys you cannot change, each with its reason:

- the **Space bar** (repeats the last action, see section 3.3),
- the digits **0 to 9** and **Ctrl + digit** (saved views, see section 11.2),
- **Ctrl + N, O, S, Shift + S, Z, Y, C, V** (files, undo, copy and paste),
- **Esc**, **Enter**, **Tab**, **Del**, **Backspace**, **F2** and **F1** (the manual, see section 3.9),
- a key you hold for the mouse (see section 16.10),
- every key with **Alt**, because Alt belongs to the mouse and holding **AltGr** shows the see-through look (see section 10.8).

The digits and the Ctrl shortcuts stay fixed.

**Resetting**

- The button with the backward arrow at the end of a row puts this command back on the key of the preset. If another command has that key by now, the same question as above appears.
- **Reset all** takes back all your own changes after a confirmation. The chosen preset stays.

- **Default:** preset **HalfCube**, no own changes.
- **Effect:** applies at once; the hints on the buttons, the ring menu and the command search show the new key straight away.

## 16.14 Tab “Help” (cards and clips at the tools)

The tab **Help** controls the small help at the tools of the toolbar and restarts the introduction and the hints (see section 3.9). A change applies **at once** and is saved.

| Setting | What it does |
|---|---|
| **Help cards at tools** | On: if you point at a tool and wait a moment, the card with name, key and a short explanation appears. Off: there are no cards, you only see the small note with the name of the tool. |
| **Clips in the help cards** | On: after pointing a little longer, a short clip unfolds under the text. Off: the card shows text only. The setting only matters while the cards are on. |
| **Introduction and hints** | **Start again** shows the introduction once more as soon as you close the settings, and every view shows its hints by itself again on your next visit. |

- **Default:** cards and clips on.
- **Effect:** applies at once. The manual beside the view (key F1) does not depend on the cards and clips. **Start again** is not a switch: it only clears what you have already seen.

## 16.15 Tab “Drawings” (name, logo, tolerance, template)

Here you set what stands in the title block of every **new** drawing (see section 15.9). Drawings that exist already stay as they are (Figure 288<!--abb:zeichnung-einstellungen-->).

![The tab “Drawings” in the settings](bilder/zeichnung-einstellungen.png)

| Setting | What it does |
|---|---|
| **Your name** | Stands under “Drawn by”. It stays on this computer. Only a new drawing writes it into the project, and whoever gets the file sees it. |
| **Your logo** | A PNG or JPEG picture to the left of the title. **Choose picture…** takes a file, **Remove** takes the logo away. Pictures that are too large are made smaller. |
| **Tolerance** | A short sentence, for example “± 1 mm”. It applies where nothing else is said. Empty means nothing. |
| **Template for new drawings** | Shows what your template holds. **Forget template** deletes it. A template is kept in the **Paper** menu (see section 15.3). |

- **Default:** all empty, no template.
- **Effect:** applies to every drawing you make afterwards. A tolerance in the template comes before the tolerance here.

# 17 Graphics quality

The 3D view can be drawn plainly or with more effort. More effort means smoother edges, soft shadows and more depth. For that, your **graphics card** has to do more work. The graphics card is the part of your computer that draws the picture. In this chapter you set how much HalfCube asks of it.

All settings in this chapter are on the tab **Graphics** of the settings (see section 16.1). They take effect **at once** on the open 3D view. You do not have to confirm anything or open a new window.

You need two terms for this chapter:

- **Moving image:** This is how the view looks while you move it, that is, orbit, pan or zoom. HalfCube has to draw quickly then, so it skips some fine detail.
- **Rest image:** This is how the view looks when the camera and the model stand still. After a short moment HalfCube improves the picture. The edges become smoother and some effects appear. After that HalfCube draws nothing more until you change something again.

> [!TIP]
> If the view stutters while you orbit, choose the level **Standard** (see section 17.1). The smoothing in the rest image, ambient occlusion and reflections act only in the rest image and do not burden orbiting. Orbiting costs most through the render resolution (see section 17.3).

## 17.1 The quality levels

A **quality level** is a ready-made combination of all graphics options. You choose a level, and HalfCube sets all options to match. There are three levels and an own choice.

**To choose a quality level:**

1. Open the settings and switch to the tab **Graphics**.
2. In the row **Quality level**, click **Standard**, **High**, **Maximum** or **Custom**.

Figure 289<!--abb:grafik-einstellungen--> shows the tab with the level “High”.

![Settings, “Graphics” tab: choosing the quality level](bilder/grafik-einstellungen.png)

Under the choice stands a sentence about the chosen level. Below it follow the button **Reset to level** and the row **Display accuracy** (see section 17.5). At the very bottom is the section **Adjust individually**. It is closed. Its rows show which values the level sets.

- **Choices:** Standard, High, Maximum, Custom.
- **Default:** High.
- **Effect:** applies at once.

**To open the individual switches:**

1. Click **Adjust individually** at the very bottom. The section opens and shows the individual switches (Figure 290<!--abb:grafik-einzeln-->).
2. A second click closes it again.

![The opened section “Adjust individually” with the first individual switches](bilder/grafik-einzeln.png)

The section is closed when HalfCube starts. When you choose the level **Custom**, it opens by itself. If you opened or closed it yourself, HalfCube remembers that until you quit the program. At the next start it begins closed again.

**What the levels set:**

| Option | Standard | High | Maximum |
|---|---|---|---|
| Highlight tone curve | On | On | On |
| Environment light | Off | On | On |
| Ground shadow | On | On | On |
| Shadow sharpness | 1024 px | 2048 px | 4096 px |
| Render resolution | Normal (×1) | Normal (×1) | Double (×2) |
| Rest-image smoothing | 16 samples | 32 samples | 32 samples |
| Ambient occlusion | Off | On | On |
| Reflections | Off | Off | Off |

What you can expect from the levels:

- **Standard:** Tone curve and ground shadow at medium sharpness, no environment light. While orbiting, this costs nothing measurable.
- **High:** Like Standard, plus environment light, a sharper shadow and ambient occlusion. The cost is low.
- **Maximum:** Like High, plus double the render resolution and the sharpest shadow. That is about four times the drawing work per frame. On weaker graphics cards, orbiting may stutter.

The statements about the cost are partly estimates made by the program. Figure 291<!--abb:grafik-vergleich--> shows the same part at the three levels.

![The same part at the three quality levels](bilder/grafik-vergleich.png)

**To make your own choice:**

1. Change a single option in the section **Adjust individually** (see sections 17.2 to 17.4).
2. The quality level jumps to **Custom**. All other options keep the values you have just seen. So your choice starts from the previous level.
3. The sentence under the choice names this starting level, for example: “Your own choice of the options below, started from the level “High”. The levels above do not change it.”

Your own choice is kept even if you pick a level in between. When you click **Custom** again later, it is back.

**To return to the starting level:** Under the choice, click the button **Reset to level**. The quality level goes back to the starting level, and your own choice is replaced by that level’s values. The button works only with the choice “Custom”. Otherwise it is grey and the tooltip reads “Only with a custom choice”.

## 17.2 Light and shadow: tone curve, environment light, ground shadow, shadow sharpness

These four options decide how the bodies are lit and how their shadow falls.

### Highlight tone curve

Bright spots on a lit body would otherwise be cut off hard into pure white. The **tone curve** rolls them off softly. Colours below that brightness stay unchanged. Lines, grid and background are not affected.

- **Choices:** On, Off.
- **Default:** On (in all three levels).
- **Effect:** applies at once.
- **Cost:** hardly measurable.

### Environment light

In addition to the sky and key light, soft light from a generated room falls on the bodies. They look more three-dimensional.

- **Choices:** On, Off.
- **Default:** On (Standard: Off, High: On, Maximum: On).
- **Effect:** applies at once.
- **Cost:** low.

### Ground shadow

Under the lowest point of the visible bodies lies an invisible ground. It catches the shadow of the bodies from a light that falls straight down from above. The ground draws only this shadow. Clear glass and acrylic throw only a light shadow (see section 14.4). The light is fixed and does not depend on the time of day or on a location.

- **Choices:** On, Off.
- **Default:** On (in all three levels).
- **Effect:** applies at once.
- **Cost:** low while orbiting. After every change of the bodies, HalfCube draws the shadow once more.

### Shadow sharpness

The shadow is calculated as a small picture, the **shadow map**. The larger this picture, the sharper the shadow edges. Here you set its size in pixels. A **pixel** is a single dot of the picture.

1. In the row **Shadow sharpness**, click **1024 px**, **2048 px** or **4096 px**.

- **Choices:** 1024 px, 2048 px, 4096 px.
- **Default:** 2048 px (Standard: 1024 px, High: 2048 px, Maximum: 4096 px).
- **Effect:** applies at once. The choice works only with the ground shadow switched on. If it is off, the three buttons are grey and the tooltip reads “Only with the ground shadow switched on”.
- **Cost:** Drawing time and graphics memory grow with the square of the size. Each step costs about four times the previous one.

## 17.3 Resolution and smoothing

Slanted and curved edges are staircases of pixels on the screen. Smoothing makes these stairs less visible. HalfCube has two ways to do it: the render resolution and the smoothing in the rest image.

### Render resolution

With **Double (×2)**, HalfCube draws the view with twice as many pixels in each direction and then scales it down to your screen. The edges become smoother. This option also works in the moving image.

1. In the row **Render resolution**, click **Normal (×1)** or **Double (×2)**.

- **Choices:** Normal (×1), Double (×2).
- **Default:** Normal (×1) (Standard: Normal, High: Normal, Maximum: Double).
- **Effect:** applies at once.
- **Cost:** about four times the drawing work per frame (2 × 2 pixels) and more graphics memory. On weaker graphics cards, orbiting may stutter.

### Rest-image smoothing

When the view stands still, the edges become smoother after a short moment. To do this, HalfCube calculates the picture several times, each time with a tiny offset, and averages the results. Each of these calculations is called a **sample**. The more samples, the smoother the result. While you orbit, the picture stays as it is. There HalfCube smooths the edges only with a simple, fast method.

1. In the row **Rest-image smoothing**, click **Off**, **16 samples**, **32 samples** or **64 samples**.

- **Choices:** Off, 16 samples, 32 samples, 64 samples.
- **Default:** 32 samples (Standard: 16, High: 32, Maximum: 32).
- **Effect:** applies at once as soon as the view stands still.
- **Cost:** none while orbiting. In the rest image the smoothing is finished after 0.3 to 1.2 seconds, depending on the value and the screen. 64 samples look hardly different from 32. That is why no level uses 64.

With **Off**, the simple method of the moving image stays. The edges are then not smoothed any further in the rest image.

## 17.4 What only works in the rest image: ambient occlusion and reflections

Two effects take a lot of computing time. HalfCube therefore draws them only in the rest image. While you orbit, they are off. When the camera stops, they appear after a short moment. While orbiting they cost nothing.

### Ambient occlusion

Less light reaches corners, grooves and holes. **Ambient occlusion** makes these places a little darker. The picture gains depth.

- **Choices:** On, Off.
- **Default:** On (Standard: Off, High: On, Maximum: On).
- **Effect:** applies at once as soon as the view stands still.
- **Cost:** none while orbiting, low in the rest image.

### Reflections

Smooth faces and the floor reflect the bodies. The effect is subtle. How strongly a face reflects depends on the **roughness** of its appearance (see section 14.5): up to 30 % it reflects fully, above that the reflection gets weaker, and from 60 % it does not reflect at all. The library appearances “Rubber black” (60 %) and “Beech wood” (70 %) therefore do not reflect.

- **Choices:** On, Off.
- **Default:** Off (in all three levels).
- **Effect:** applies at once as soon as the view stands still.
- **Cost:** none while orbiting, low in the rest image.

## 17.5 Display accuracy

HalfCube shows curved faces and edges as many small, flat **triangles** and short straight pieces. The **display accuracy** decides how fine this cutting is. With finer cutting, small holes, for example, look rounder when you zoom in.

This setting changes only the display. The model itself, its checks and its volume stay the same. It is also not part of the quality levels: the levels do not change the accuracy.

**To set the accuracy:**

1. Open the settings and switch to the tab **Graphics**.
2. Find the row **Display accuracy**. It sits directly under the quality level.
3. Click **Normal**, **Fine** or **Very fine**.
4. HalfCube rebuilds the model at once.

Figure 292<!--abb:grafik-genauigkeit--> shows a small circular edge at the levels “Normal” and “Very fine”.

![Display accuracy: Normal on the left, Very fine on the right](bilder/grafik-genauigkeit.png)

- **Choices:** Normal, Fine, Very fine.
- **Default:** Normal.
- **Effect:** applies at once. A change rebuilds the model at once.
- **Cost:** **Fine** has about twice and **Very fine** about four times as many triangles as Normal. On plates with many holes, rebuilding takes up to about ten times longer.

> [!NOTE]
> Choose **Fine** or **Very fine** only when you want to check round shapes up close. **Normal** is enough for everyday work.

## 17.6 Remembered calculations (faster opening)

A large document needs time when you open it for the first time, because HalfCube calculates every step of the timeline. So that it goes faster next time, HalfCube remembers the results on your PC.

This is how it works:

- When you open a document **for the first time**, HalfCube calculates everything. That takes as long as before.
- HalfCube remembers the results only when the calculating took about one and a half seconds in total and the calculation was then quiet for three seconds. Small documents are therefore not remembered.
- When you open the same document **the next time**, HalfCube takes over every step that has not changed. That is much faster. If you changed something, HalfCube calculates only what depends on it.
- **Imported parts** (meshes, STEP, IGES) and everything built on them are always calculated again. Sketches too; that is quick.
- The results belong to one **display accuracy** (see section 17.5). If you change it, HalfCube calculates again when you first open the document.

**Where, and how safe?** The results are only on your PC, in the local folder of HalfCube (`%LOCALAPPDATA%\HalfCube\session\saved-steps`). They are **never inside the project file**. The files are encrypted, and their names tell nothing about your documents. A file that is damaged or changed, or comes from another HalfCube version, is deleted. HalfCube then calculates the document as usual.

**How much space?** All remembered calculations together take at most 2 GB. If there is more, the oldest goes first. What was not used for 90 days, HalfCube deletes at the next start. If less than 2 GB stays free on the drive, HalfCube writes nothing.

**To empty the remembered calculations:**

1. Open the settings and switch to the tab **Graphics**.
2. Find the row **Remembered calculations**. It names the space in use ("In use: …") or "Nothing is remembered."
3. Click **Empty**.
4. The row shows "Emptied."

Figure 293<!--abb:grafik-gemerkte-berechnungen--> shows the row. The numbers in the picture: 1 the button **Empty**, 2 the line with the state. Here it says “Nothing is remembered.” Otherwise it names the space in use.

![The row “Remembered calculations” on the tab “Graphics”: the button “Empty” (1) and the line with the state (2)](bilder/grafik-gemerkte-berechnungen.png)

Emptying is **safe**. It deletes no documents. They only open more slowly once afterwards.

If HalfCube cannot delete everything, the message "The remembered calculations could not be deleted completely" (HC-STEPS-001) appears. At least one file is then still in use or protected. Try again in a moment.

# 18 Installing and uninstalling

HalfCube comes with its own **setup**. This is an installation program in a single file. It leads you through the installation in five steps: Welcome, Licence, Location, Installing, Done.

The setup installs HalfCube only for your Windows user account. You do not need administrator rights for this. The setup is available in German, English, Spanish, French, Italian and Russian, and you can have it shown light or dark.

## 18.1 Starting the setup, choosing the language and light or dark

**Getting the setup:**

1. Open the page with the releases of HalfCube: `github.com/sushiflux/HalfCube/releases`.
2. Download the file that begins with `HalfCube-Setup-`. The name gives the version and the channel, for example `-nightly` or `-beta`. A file without a channel in its name is a release version. Which channels exist and what they mean is explained in section 19.4.

**Starting the setup:**

1. Double-click the downloaded file. Start it normally, not with **Run as administrator**. As administrator, the program and its settings could end up in the account of the administrator instead of yours. The setup reports this with the code HC-SETUP-001.
2. Windows may show a warning at the start because the setup is not digitally signed yet. For this reason, download the setup only from the page above.

The setup does not have the usual Windows window frame but a window of its own. You drag it by the bar at the top. At the right end of the bar are three buttons (see Figure 294<!--abb:installation-willkommen-->):

- the **sun** or the **moon**: The button switches between the light and the dark design. At the start the setup follows the Windows setting for apps.
- **Minimize**,
- **Close** (the cross).

On the left, a dark side panel shows the logo, the steps and the version of the setup. The current step is highlighted, finished steps carry a check mark.

![The setup: welcome and language choice](bilder/installation-willkommen.png)

**On the page “Welcome”:**

1. Choose the language. Six cards are offered: **Deutsch**, **English**, **Español**, **Français**, **Italiano** and **Русский**. At the start the language of your Windows display is chosen if the setup offers it. Otherwise it is English. A click on another card switches the whole window at once.
2. If you like, choose light or dark with the sun/moon button.
3. Click **Next**.

HalfCube takes both, the language and light or dark, over at its first start. You can change them later in the settings (see sections 16.3 and 16.4).

Below the language cards there are three short lines about what HalfCube is: sketches with constraints and dimensions, a timeline in which every step stays editable, and the statement “Free to use, source-available, no account”. With **Cancel** or the Esc key the setup asks whether you really want to cancel (see section 18.3). The Enter key acts like **Next**.

> [!NOTE]
> **Is HalfCube already installed?** Then the page is called **Update HalfCube**. It names the installed version and says that it will be replaced. Your projects, settings and calculated films are kept. To the left of **Cancel** there is the button **Uninstall** (see section 18.4). With an update you cannot change the folder. Everything else works like a new installation. Updates that HalfCube finds by itself do not need this setup (see chapter 19).

## 18.2 Confirming the licence and choosing the location

**The page “Licence”:**

This page says which licence HalfCube is under. The short version: HalfCube is provided under the PolyForm Shield License 1.0.0. It permits free use, private and commercial, and changes for your own use. Offering products that compete with HalfCube is excluded. No warranty. More about it is in chapter 22.

The page shows (see Figure 295<!--abb:installation-lizenz-->):

- a box with the **full licence text**. You can scroll it. The text is the English original. Below it, under the heading **Notices (file NOTICE)**, follow the required notices,
- a line with a note on the source code of HalfCube,
- three cards with components from other projects and their licence: **Open CASCADE**, **planegcs** and **Eigen**,
- the checkbox **I agree to the licence terms**.

How to go on:

1. Read the licence.
2. Tick **I agree to the licence terms**.
3. Click **Next**.

As long as the tick is missing, **Next** is grey, and under the checkbox it says **Please agree to the licence terms to continue.** With **Back** you return to the previous page.

![The setup: confirming the licence](bilder/installation-lizenz.png)

**The page “Location”:**

Here you decide where HalfCube goes (see Figure 296<!--abb:installation-ort-->). The page is called **Where does HalfCube go?** and says: Installed just for you – no administrator rights.

![The setup: the folder for HalfCube](bilder/installation-ort.png)

The page has these parts:

- **Program folder:** The folder HalfCube is installed into. At the start this is the folder `HalfCube` in the local application data folder of your account (`%LOCALAPPDATA%\HalfCube`). Section 19.1 explains why.
- **Change …:** Opens the Windows window for choosing a folder. If you choose a folder that is not called `HalfCube`, the setup adds the subfolder `HalfCube`. This way HalfCube never ends up in the middle of your documents.
- A line with the **space needed**, for example “Needs about … MB, … GB free”, and a small bar next to it. If the folder is not possible, the reason appears here in red.
- **Start menu entry:** A switch. It is on at the start.
- **Desktop shortcut:** A switch. It is on at the start.
- A note: “Your projects (.hcube) and your settings stay on updates and uninstall.”

Not every folder is allowed. The setup refuses:

- drives, for example `C:\`, your user folder and other standard folders such as **Desktop**, **Documents**, **Downloads**, **Pictures**, **Music** and **Videos**,
- system folders such as the Windows folder and the program folders,
- folders that already contain other files. Only an empty folder, a new folder or an existing HalfCube installation is allowed.

In these cases the button **Install** is grey, and the message names the reason. Then choose a folder of its own, for example `…\HalfCube`.

Click **Install** when everything is right. With an update the button is called **Update**.

## 18.3 Installing and Done

**The page “Installing”:**

The setup now works by itself. It usually takes less than a minute. You see:

- a large percentage and a progress bar,
- on the right a figure like “… of … MB”. The progress is measured on the target folder. A note at the bottom left points this out too,
- five steps, the current one in bold: **Checking requirements**, **Preparing the package**, **Extracting program files**, **Creating shortcuts** and **Finishing**. A finished step carries a check mark and the past tense, for example **Program files extracted**.

There is nothing to click in the meantime. **Next** is grey. You cannot close the window until the setup is finished. You can minimise it, though.

**If the installation is interrupted:** Then the page is called **Setup interrupted**. The reason is shown below it in full, with an error code. The bar is red and shows where the setup stopped. With **Copy** you put the whole message on the clipboard, for example for a bug report. **Back** leads to the page **Location**. **Try again** starts the installation once more.

| Code | Message | What you can do |
|---|---|---|
| HC-SETUP-001 | Setup is running with administrator rights | Close the setup. Start the file normally with a double-click. |
| HC-SETUP-002 | This folder cannot be the program folder | Choose a folder of its own, for example `…\HalfCube`. |
| HC-SETUP-003 | The target folder is not empty | Choose an empty folder or a new subfolder. |
| HC-SETUP-004 | Not enough space on the drive | Free some space or choose another folder. The message names the space needed and the free space. |
| HC-SETUP-005 | The setup file is damaged | The file was not downloaded completely or was changed. Download it again. This code also appears when the licence text is missing from the package. |
| HC-SETUP-006 | The installation package could not be extracted | A virus scanner may be checking the file. Wait a moment and try again. |
| HC-SETUP-007 | The program files could not be installed | Usually another program, for example a virus scanner, holds files in the target folder. Wait a moment and try again. Your projects are not affected. Below the message is an excerpt from the log. |
| HC-SETUP-008 | The installation took too long | The setup stops after 15 minutes. The target folder may be incomplete. A new attempt replaces it. |
| HC-SETUP-009 | The program is missing after installation | A virus scanner may have removed the file. Check its messages and try again. |
| HC-SETUP-010 | The installer could not be started | A virus scanner may be blocking it. Try again. |
| HC-SETUP-011 | HalfCube could not be started | The setup itself succeeded: HalfCube is installed and stays unchanged. Only the start through **Start HalfCube** failed. The message appears in a window of its own after the setup. Start HalfCube from the Start menu. |

If you click **Cancel** before installing, the setup asks: **Cancel setup? Nothing has been installed yet.** Choose **Cancel setup** or **Continue setup**.

**The page “Done”:**

The last page is called **HalfCube is ready**. With an update it is called **HalfCube is up to date**. The subtitle reads “Three hints to get you started with HalfCube.” The three hints are:

- **Sketch first, then dimension:** Draw a sketch and type the dimensions right away (see chapters 4 and 5).
- **Extrude with E:** E pulls a sketch area or a body face up into height (see chapter 9).
- **Views on the digit keys:** Ctrl + digit saves the camera, the digit jumps back (see chapter 11).

At the bottom there are two buttons:

- **Start HalfCube:** Starts HalfCube and closes the setup. How to go on is in chapter 2.
- **Close:** Closes only the setup.

Windows now lists HalfCube in the list of installed apps. Unless you switched them off, there is also an entry in the Start menu and a shortcut on the desktop.

## 18.4 Uninstalling HalfCube

To uninstall, you use the same setup:

1. Quit HalfCube. Save your work first.
2. Start the setup once more.
3. On the first page, click **Uninstall**. The button is to the left of **Cancel**.

Alternatively, Windows lists HalfCube in the list of installed apps. The way through the setup is described here. If you uninstall from the list of apps, the program is removed without a page before. Your projects, settings and calculated films always stay then: that route does not have the box **Also remove settings**, and uninstalling deletes films only when it has named them to you first.

**Calculated films** (see section 9.68) are deleted when you uninstall through the setup, also when HalfCube is installed in a folder of your own. The page names their number and size first. Save the films you want to keep as videos before that. Saved videos are kept. After an uninstall from the list of apps the films are still in the folder `%LOCALAPPDATA%\HalfCube Data\films`. If you no longer need them, you can delete the folder `%LOCALAPPDATA%\HalfCube Data` by hand. If you install HalfCube again, it shows them again.

Both ways also delete what HalfCube has remembered on this computer about the places of files (**part from file**, see section 9.61) and the saved calculations.

**The page “Uninstall HalfCube?”** shows two cards (see Figure 297<!--abb:installation-deinstallieren-->):

- **Removed:** The program with its size, the entry in the Start menu and the shortcut on the desktop. If there are calculated films, their number and size stand below, for example “2 calculated films (1.3 GB). Films saved as videos are kept.”
- **Kept:** Your projects (`.hcube`) and your settings. The setup does not touch the project files. They are where you saved them.

Below the cards is the box **Also remove settings**. It is not ticked, so the settings stay if you do nothing. If you tick it, the cards change their text: the settings then appear under **Removed**.

![Uninstalling HalfCube](bilder/installation-deinstallieren.png)

> [!NOTE]
> The settings of the program, for example colour theme and language, are in the data folder `%APPDATA%\HalfCube` in the file `settings.sqlite`. Without the tick they stay, and after a new installation they are back. With the tick, the setup deletes the settings file with its extra files (`-wal`, `-shm`) and the copies of damaged files (`settings.damaged-…`) after the program has been removed, as well as the file `setup-choices.json`, in which the setup keeps your language and colour choice for the first start. It also removes what **3D print** remembers: the file `print-slicer.json` with the slicers found and your choice, and the 3MF files in the folder `print-cache`.
>
> **Unsaved work is kept:** The setup does not delete the automatic backups in the folder `recovery` (see section 20.9) while they hold work from a crash. HalfCube offers them for restoring after a new installation. The setup deletes exactly these files and no folder with its content. If you want to remove the data folder completely, delete it yourself after uninstalling.
>
> **Remembered calculations:** What HalfCube keeps for faster opening (see section 17.6) is not in the data folder but in the local folder `%LOCALAPPDATA%\HalfCube\session\saved-steps`. It holds only intermediate results, no documents. Uninstalling always deletes them too, also without the tick for the settings.

The button **Cancel** is preselected. So the Enter key cancels without deleting anything. To delete, click the red button **Uninstall**.

**The removal:** The setup again shows a percentage and a bar with three steps: **Closing HalfCube**, **Removing program files** and **Removing shortcuts**. If HalfCube is still running, the setup closes it itself in the first step. You cannot close the window in the meantime.

**The page “HalfCube was removed”:** It thanks you and shows once more what is kept (**Still there**): your projects and your settings. After a new installation, your settings are back. If you ticked **Also remove settings**, **Still there** lists only what stayed (your projects and, if there is any, unsaved work from a crash), and a second card says that the settings were removed. If a file could not be deleted, for example because another program holds it, the second card names it. Delete it by hand in the folder `%APPDATA%\HalfCube` then. If a calculated film could not be deleted, for example because a running HalfCube is working on it or another program holds a file, another card says so. Delete the rest by hand in the folder `%LOCALAPPDATA%\HalfCube Data\films` then. The uninstall still counts as done. Click **Close**.

**If the removal does not work:** Then the page is called **Uninstall interrupted**. The reason is shown below it, with a code and the button **Copy**.

| Code | Message | What you can do |
|---|---|---|
| HC-UNINST-001 | HalfCube is not installed | The setup found no installation that could be removed. |
| HC-UNINST-002 | The uninstaller could not be started | The message names the reason. Try again. |
| HC-UNINST-003 | HalfCube could not be removed completely | The program folder may still be partly there. Quit HalfCube and try again. Your projects are not affected. |
| HC-UNINST-004 | The program folder is still there | Probably another program holds it. After a restart you can delete it by hand. Your projects are not affected. |

# 19 Updates and “What’s new”

An **update** is a newer version of HalfCube. The Windows program finds updates by itself, downloads them in the background and installs them after your click. You do not have to look for an installer file.

## 19.1 Where HalfCube is installed

The setup installs HalfCube for your user account only, into the folder `%LOCALAPPDATA%\HalfCube`. You do not need administrator rights for this. Updates do not need them either.

## 19.2 The dot on the “i”

On the right of the title bar of HalfCube there is an “i”. It opens the window “About HalfCube”. When there is something to say about updates, the “i” shows a small mark at its top right corner. The “i” itself stays the same size. The hint text appears when you point at the “i” with the mouse. Figure 298<!--abb:update-info-punkt--> shows the “i” with the dot for “Update available”.

![The dot on the “i” in the title bar](bilder/update-info-punkt.png)

| Mark on the “i” | Meaning | Hint text |
|---|---|---|
| No mark | Nothing new. | – |
| Filled dot | An update is available. | Info · Update available |
| Thin ring that fills up, plus dot | The update is downloading. | Info · Downloading update 42% |
| Ring with a check mark | The update is downloaded and verified. Only the restart is left. | Info · Update ready |
| Empty ring | The update installs when you quit HalfCube. | Info · Update installs when you quit |
| Warning triangle | A manual check or the download failed. | Info · Update check failed or Info · Update failed |

Figure 299<!--abb:update-info-zustaende--> shows the marks from left to right in the order of the table: dot, ring with dot, ring with check mark, empty ring, warning triangle.

![The marks on the “i” in all states](bilder/update-info-zustaende.png)

The warning triangle stays until a check or download succeeds. If a check that HalfCube started by itself fails, for example because you have no internet, HalfCube shows nothing.

## 19.3 How to check for updates

HalfCube also checks by itself (see section 19.4). You can check yourself at any time:

1. Click the “i” in the title bar. The window “About HalfCube” opens on the tab “Info”.
2. At the top is the card “Updates”. Click **Check for updates** there. The button is always there.
3. Wait a moment. While HalfCube checks, a small circle turns inside the button.

Afterwards the card shows what HalfCube found:

- **HalfCube is up to date:** You have the newest version. Below it you see when HalfCube last checked.
- **Update available:** A newer version exists. The download starts by itself (see section 19.5).
- **Update check failed:** See section 19.8.

Below the card are three links: **Show what’s new**, **What can HalfCube do?** and **Update settings**. Figure 300<!--abb:update-karte-zustaende--> shows the card in four states: update available, downloading, update ready and failed.

![The card “Updates” in “About HalfCube”](bilder/update-karte-zustaende.png)

## 19.4 How often HalfCube checks for updates

By default HalfCube checks at every start. To change this:

1. Click the gear in the title bar. The settings open.
2. Switch to the tab **Updates**.
3. Under **Check for updates**, choose one option:

| Choice | What HalfCube does |
|---|---|
| At every start | Checks after every start. This is the default. |
| Once a day | Checks at start, but at most once a day. |
| Once a week | Checks at start, but at most once a week. |
| Manually only | Never checks by itself. |

Figure 301<!--abb:update-einstellungen--> shows the tab with the default.

![Settings, tab “Updates”](bilder/update-einstellungen.png)

With every choice, **Check for updates now** (on the tab “Updates”) and **Check for updates** (in “About HalfCube”) always work.

The tab also shows:

- at the top the **channel** your updates come from. You can change it here.
- the **installed version** and, next to **Check for updates now**, when HalfCube last checked.
- at the bottom **Show what’s new**.

At first, the channel of the installer you installed HalfCube with applies. You get finished versions in every channel:

| Channel | Which updates you get |
|---|---|
| Release | Finished versions only. |
| Beta β | Finished versions and betas. A beta shows earlier what goes into the next finished version. |
| Nightly α | Finished versions and nightlies. A nightly is the latest state and can still have bugs. |

To change the channel:

1. On the tab **Updates**, choose the new channel under **Channel**. HalfCube saves the choice at once. It applies from the next check on and also stays after updates.
2. Click **Check for updates now** if you do not want to wait for the next check.

> [!NOTE]
> HalfCube never installs an older version. If you change from “Nightly” to “Release”, for example, you keep your version until a newer finished version appears. HalfCube no longer offers an already downloaded update that does not belong to the new channel. While an update is downloading, the channel cannot be changed. If you run an installer later, the channel of that installer applies again.

> [!NOTE]
> Apart from updates and bug reports, HalfCube goes to the internet only when you search for or load surfaces from Poly Haven (see section 14.4).

> [!NOTE]
> When it checks, HalfCube asks the update server on GitHub for the list of versions. HalfCube sends neither your designs nor personal details. This is a general property of every internet request: the server that answers it sees the internet address of your connection. On your computer HalfCube stores only the setting and the time of the last check.

## 19.5 What happens when an update is found

When a check finds an update, HalfCube downloads it **right away in the background**. You keep working as usual. You do not have to click anything.

1. HalfCube downloads the **complete package** of the new version. If you skipped several versions, it downloads only the newest one.
2. Then HalfCube checks the file with a **checksum** (SHA-256). A checksum is a fingerprint of the file. It shows that the file is complete and unchanged.
3. Only when the checksum matches does HalfCube show “Update ready”.

You see the progress on the ring around the “i” and in the card “Updates”. There you can choose **Show progress**. The window “Update” opens. It shows:

- your **installed** version on the left and the **new** one on the right, each with its channel,
- the size of the download,
- under the heading “What’s new in …” with the version number, the **new features of the new version** as a list you can scroll, sorted by area,
- below it the link **Show all changes** (see section 19.9).

Figure 302<!--abb:update-fenster--> shows the window when the update is ready.

![The window “Update”](bilder/update-fenster.png)

**Later** closes the window. The download goes on.

> [!NOTE]
> A downloaded update is **never installed by itself**, not even at the next start. It waits until you start it yourself.

## 19.6 Installing the update

When the “i” shows the ring with a check mark, the update is ready. You have two ways.

**Restart now:**

1. Click **Restart now** in the card “Updates”. You also find the button in the window “Update”.
2. If the open document has unsaved changes, a warning appears. For an update HalfCube restarts without asking, and the changes would be lost. The warning names the document and the number of steps in the timeline. Save first (see chapter 20) if you want to keep them.
3. In the warning (see Figure 303<!--abb:update-neustart-warnung-->), choose:
   - **Discard and restart:** HalfCube closes, installs the update and starts again. The unsaved changes are gone.
   - **Install on quit:** You keep working. The update is installed as soon as you quit HalfCube.
   - **Cancel:** Nothing happens. You keep working.
4. If the document has no unsaved changes, no warning appears. HalfCube restarts at once.

![The warning before the restart](bilder/update-neustart-warnung.png)

**Install on quit:**

1. In the warning, choose **Install on quit**.
2. The “i” now shows an empty ring. The card says “Installs when you quit”.
3. Quit HalfCube as usual. The update is installed afterwards. The next time you start, the new version runs.

You can change your mind: click **Cancel scheduled install** in the card “Updates”. The update then stays “ready”.

> [!TIP]
> Save your document before you restart. Or choose “Install on quit”: when you quit, HalfCube asks whether you want to save.

## 19.7 If you have not updated for a while

If you have not updated HalfCube for a while, that is no problem. You get the newest version directly, not one version after another. The window “Update” shows what is new in this newest version. What was added earlier, you see through the link **Show all changes**.

## 19.8 When something goes wrong

When an error occurs, HalfCube shows a message with an error code. The installed version stays unchanged and keeps working. Click **Details** in the card to see the complete message. **Copy** puts it on the clipboard, for example for a report to the developers. Figure 304<!--abb:update-fehler-details--> shows the message after a checksum error.

![The complete error message with details](bilder/update-fehler-details.png)

| Code | What happened | What you can do |
|---|---|---|
| HC-UPDATE-001 | The check failed. The update server did not answer, or its answer was unreadable. | Check your internet connection, firewall and proxy. Click **Try again** or **Check for updates**. |
| HC-UPDATE-002 | The checksum of the downloaded file does not match. The file is damaged or was changed. HalfCube does not use it. It stays behind as an unfinished file, and the next successful download replaces it. The installed version stays unchanged. | Click **Try again**. HalfCube then first asks the update server again. |
| HC-UPDATE-003 | The download was interrupted, or the file could not be saved. | Check your internet connection and free disk space. Click **Try again**. |
| HC-UPDATE-004 | The downloaded update could not be applied. HalfCube could not start the installation. | Try the restart again, or choose **Install on quit**. |
| HC-UPDATE-005 | The channel could not be changed. The choice could not be saved, or an update was being downloaded. The previous channel still applies. | Check your free disk space and wait for a running download to finish. Then choose the channel again. |

After a failed download, HalfCube tries again by itself at the next due check.

**Try again** first asks the update server again and then downloads what it offers now. An update that has been repaired in the meantime is downloaded. If there is an even newer one, HalfCube downloads that one. If the server has withdrawn the update, HalfCube shows “HalfCube is up to date”. Without an internet connection the error HC-UPDATE-001 appears.

### When a newer update cannot be downloaded

Sometimes an update is already ready and a later check finds an even newer one. If the download of that newer update fails, the ready update is not lost. You can still install it.

HalfCube then shows an extra notice:

- In the card “Updates”, the card grows by one row at its bottom edge. It says, for example: “The newer update v2026.11.12.4.4410 (α) could not be downloaded. (HC-UPDATE-003)”. The text in brackets is the error code.
- In the window “Update”, the same row appears above the buttons.

The row has two buttons:

- **Details** shows the complete error message, which you can copy.
- **Try again** first asks the update server again. If the newer update has been repaired, it is downloaded. If there is an even newer one, that one is downloaded instead. If the newer update has been withdrawn, the notice disappears and the ready update stays. Without an internet connection the notice shows the error code HC-UPDATE-001, and the ready update stays ready.

The notice also disappears by itself as soon as a check no longer finds the newer update. The ready update is kept. **Restart now** installs it as usual.

### When HalfCube does not check for updates

In these cases HalfCube does not check. The tab “Updates” in the settings names the reason:

- **Development build:** “This development build does not check for updates.”
- **Not started from the installation:** “HalfCube is not running from its installation here, so it does not check for updates.” Install HalfCube with the setup.
- **Portable copy:** “A portable copy does not check for updates.”

## 19.9 “What’s new” and “All changes”

The window “What’s new” shows what is new in the version you are running now. It shows only this one version. At the top are the version number, a badge for the channel (Nightly or Beta; a release version has no badge) and the date of the entry, for example 2026-11-27. Below, the changes are sorted by area, for example “Sketch” or “Bodies”. A coloured badge before each line names the kind of change: New, Changed, Fixed, Security, Removed or Deprecated. If the entry is long, you scroll inside the window.

**By itself:** After an update, the window opens at the first start of the new version (see Figure 305<!--abb:update-was-ist-neu-->).

![The window “What’s new”](bilder/update-was-ist-neu.png)

**Closing:** The close button, the Esc key or a click next to the window closes it. After that it does not open by itself again for this version.

**It does not open** when you install HalfCube for the first time, while the welcome window is open, or when the entry of the new version contains nothing you would notice.

**Looking at it later:**

- Click **Show what’s new** in the window “About HalfCube”, or
- open the settings, switch to the tab **Updates** and choose **What’s new**.

The entries appear in your language. They are built into HalfCube and need no internet connection.

### All changes

The window “All changes” shows older versions. You reach it like this:

1. Open the window “What’s new” or the window “Update”.
2. Click the link **Show all changes**.

At the top, the window says how many versions it contains. Below, every version is listed, the **newest first**. Each has its version number, its date and its changes, sorted by area and with the coloured badges. Figure 306<!--abb:update-alle-aenderungen--> shows it. You scroll inside the window. The close button, the Esc key or a click next to the window closes it.

![The window “All changes”](bilder/update-alle-aenderungen.png)

If you open the window from “What’s new”, it shows all versions of your channel that are built into HalfCube. It needs no internet connection for that. If you open it from the window “Update”, it shows the versions from the description of the new update.

# 20 Files: saving, opening, recovering

A **document** is what you work on in HalfCube: sketches, bodies, dimensions and the unit. You save it in a **project file**. It has the extension `.hcube`. This chapter shows how to save and open project files, what happens to your work after a crash, and what the messages mean.

## 20.1 The most important points

- All file commands are in the **File** menu at the left of the title bar.
- A dot on the document tab shows that there are **unsaved changes**.
- HalfCube backs up your work **automatically** in the background. After a crash it offers to restore it at the next start.
- If someone else has the same file open, HalfCube warns you.
- HalfCube does not open a file from a newer HalfCube version. It shows a message with an error code instead.

## 20.2 The “File” menu

Click **File** in the title bar, to the right of the name HalfCube. Figure 307<!--abb:datei-menue--> shows the menu.

![The “File” menu](bilder/datei-menue.png)

| Entry | Shortcut | What happens |
|---|---|---|
| New | Ctrl+N | Creates a new, empty document. |
| Open… | Ctrl+O | Opens a project file that you choose in the file window. |
| Save | Ctrl+S | Saves the document to its file. If it has none yet, you are asked for a name and a place. The entry is grey when there is nothing to save. |
| Save as… | Ctrl+Shift+S | Saves the document under a new name or in a new place. The document then belongs to the new file. |
| Export… | | Opens the export, with which you pass the bill of materials on as a table (see section 14.8). The document stays unchanged. |

On the welcome screen you can also open a file with **Open or import**.

**To save for the first time:**

1. Choose **File › Save** or press Ctrl+S.
2. In the “Save project” window, choose a folder and a name. The file type is “HalfCube project” (`.hcube`).
3. Confirm with **Save**. The name appears on the document tab.

**To open a file:**

1. Choose **File › Open…** or press Ctrl+O.
2. In the “Open project” window, choose the file.
3. Confirm with **Open**.

HalfCube recognises its files by their content, not by their extension. A renamed file can still be opened.

> [!NOTE]
> HalfCube saves **safely**: it first writes a new version next to the file and replaces the old one only when the new one is complete. If saving is interrupted, the existing file stays intact.

## 20.3 The dot on the document tab

The document tab shows the file name. A document without a file is called “Untitled”. A **dot** appears after the name as soon as you have changed something that is not saved yet. It disappears after saving. Figure 308<!--abb:datei-tab-punkt--> shows the tab with the dot. If you point at it with the mouse, you read “Unsaved changes”.

![The document tab with the dot for unsaved changes](bilder/datei-tab-punkt.png)

## 20.4 The unit of the document

Every document has a **length unit**: millimetres, centimetres, metres, inches or feet. It decides in which unit you see and enter lengths. The unit belongs to the document and is saved with it. New documents start with millimetres.

To change it:

1. In the **Browser** on the left, open the entry **Document settings** if it is closed.
2. In the row **Units**, click the selection field. Figure 309<!--abb:datei-einheiten--> shows the open list.
3. Choose a unit. The tick marks the chosen one.

![The unit of the document in the browser](bilder/datei-einheiten.png)

The dimensions of your body do not change. Only the display and the input change to the other unit. For example, 25.4 millimetres become 1 inch. Changing the unit counts as a change to the document: the dot appears on the tab, and you save it with the rest.

**Typing a unit after the number:** When you type a value, you may write the unit right after the number, with or without a space. This works while drawing, for dimensions and in the “Extrude” dialog. HalfCube converts the value. In a document set to millimetres, “4 cm” becomes the length 40 mm, for example. If you write no unit, a length uses the unit of the document and an angle uses degrees.

| What | Unit | How you type it | Example |
|---|---|---|---|
| Length | Millimetre | `mm` | `12.5 mm` |
| Length | Centimetre | `cm` | `4 cm` |
| Length | Metre | `m` | `1.2 m` |
| Length | Inch | `in` or `"` | `1.5 in`, `5"` |
| Length | Foot | `ft` or `'` | `2 ft`, `2'` |
| Angle | Degree | `°` or `deg` (without a unit, degrees are used) | `30°`, `30 deg` |
| Angle | Radian | `rad` | `0.5 rad` |

You can write a comma or a point as the decimal sign. The case of the unit does not matter. Formulas such as “2 * 15 mm” or “d0 / 2” are possible too (see section 5.10). The same units apply in a formula. Angles go up to 3600°, which is ten full turns. If HalfCube does not know the unit, or it does not fit the value (for example “mm” for an angle), the field tells you. The messages are in section 21.4.

Lengths and coordinates go up to 500 metres. If you enter a larger value, the field tells you the largest value allowed, in the unit of the document. HalfCube does not open a file that goes beyond this limit (or another size limit). You then see `HC-FILE-006`, and the message names the limit that was exceeded.

> [!NOTE]
> The unit of length and the mass unit (see section 14.6) are the two settings you find in the browser instead of in the settings. They belong to the document, not to the program.

## 20.5 “Save changes?”

HalfCube asks before unsaved changes could be lost: with **New**, with **Open…** and when you close the window. Figure 310<!--abb:datei-speichern-fragen--> shows the question.

![The question “Save changes?”](bilder/datei-speichern-fragen.png)

The question names the document and says what happens next: a new document, the choice of a file, or HalfCube closing. You have three choices:

- **Save:** The document is saved, then it carries on. If it has no file yet, HalfCube asks for a name and a place. If you cancel that window, it does **not** carry on and your changes stay.
- **Don’t save:** The changes are lost. This cannot be undone.
- **Cancel:** Nothing happens. The Esc key does the same.

## 20.6 “File is already open”

When you open a file, HalfCube creates a small, hidden **lock file** next to it. It is named like the project file, with `~$` in front and `.lock` at the end. It tells other HalfCube sessions: this file is open right now. HalfCube removes it again when you close the file.

The lock **prevents nothing**. It only warns. If you want to open a file that someone else has open, you see the message in Figure 311<!--abb:datei-bereits-geoeffnet-->. It names the file, who has it open and since when.

The lock file gives away no names. So the message only says whether it is **you** (in another HalfCube program on this computer) or **someone else, or another computer**. Lock files of older HalfCube versions still hold the user and the computer; then the message names both.

![The warning “File is already open”](bilder/datei-bereits-geoeffnet.png)

- **Cancel** (preselected): The file stays closed. This is usually right.
- **Open anyway:** You open the file anyway. Then both sides can save and overwrite each other’s changes.

**When does “Open anyway” make sense?** When the lock is stale. This happens when HalfCube crashed on the other computer and the lock file stayed behind. If in doubt, ask whether the file is really open there.

A stale lock from **your own** computer, for example after a crash, is taken over by HalfCube without asking.

The same warning appears when you save and the file has been locked elsewhere in the meantime. There the button is **Save anyway**.

If HalfCube cannot create a lock file, for example in a read-only folder or on a network share, a notice with the code HC-FILE-030 appears. You can keep working and saving. But others who open the file at the same time are not warned.

## 20.7 After a crash: restoring

While you work, HalfCube backs up your document **automatically**:

- The backup is made as soon as you have changed nothing for three seconds. If you work without a pause, it is made after one minute at the latest.
- A backup is made only if there are unsaved changes. If the document contains large mesh files (see section 9.51), a backup takes longer. The next one then waits somewhat longer, one minute at most.
- Your project file stays untouched. The backup lies in the HalfCube data folder on your computer.
- When you save or discard the changes, HalfCube deletes the backup.

If you close HalfCube normally, no backup stays behind. If HalfCube crashes or is ended abruptly, for example by a power cut, it shows the window in Figure 312<!--abb:datei-wiederherstellung--> at the next start.

![The window “HalfCube did not close properly”](bilder/datei-wiederherstellung.png)

Each backup has a row with the name of the document, the time of the backup and, if there is a file, the time of the saved file, otherwise “Never saved”. You choose:

- **Restore:** The document opens with all its changes. It counts as unsaved. Save it afterwards.
- **Discard:** HalfCube asks first. If you confirm with **Discard**, the backup is deleted for good.
- **Decide later:** Nothing happens. The backup stays and HalfCube asks again at the next start.
- **Restore** (bottom right): restores the document. With several backups the button reads **Restore newest** and brings the most recent backup into this window.

Two notes in the row:

- “The saved file no longer exists”: The document comes back as “Untitled”. Save it with **Save as…**.
- “The saved file was changed since the backup was made”: The file on the disk is newer than the backup. If you save the restored document into the same file, you overwrite those changes. If in doubt, choose **Save as…**.

A window shows one document. If there are several backups, you restore one in this window. The others are kept and offered again at the next start.

> [!TIP]
> Still save regularly. The automatic backup is a safety net for emergencies, not a replacement for saving.

If HalfCube cannot back up, for example because there is no space, the notice “Automatic backup not possible” (HC-FILE-020) appears. Your document is unchanged in the program. Save it with Ctrl+S. HalfCube tries the backup again after a minute.

If the document is too large, the notice “The document is too large to save” appears instead (also HC-FILE-020). The sketches and steps then need more space than a project file holds (at most 12 MiB). The message names both sizes. The last changes are neither backed up nor can they be saved. Nothing was written, and the previous file stays as it is. Delete steps you no longer need, or undo the last changes. HalfCube tries the backup again later.

## 20.8 Error messages when saving, opening and exporting

Each message names the file and an error code. **Copy** puts the whole text on the clipboard so that you can pass it on. A failure **never** leaves a file half overwritten: the existing file stays unchanged, and your changes stay in the program. Figure 313<!--abb:datei-fehler-neuere-version--> shows the message for a file from a newer version as an example.

![Message for a file from a newer HalfCube version](bilder/datei-fehler-neuere-version.png)

**When opening**

| Code | What happened? | What can you do? |
|---|---|---|
| HC-FILE-001 | The file could not be read. | Check that it still exists, that you may read it and that no other program locks it. |
| HC-FILE-002 | The file is larger than 256 MiB. | HalfCube opens files only up to this size. The message names the size of the file. |
| HC-FILE-003 | The file is not a HalfCube project file. | Check that it is the right file. |
| HC-FILE-004 | The file is damaged: cut off, altered, or the checksum does not match. | Restore it from a backup. |
| HC-FILE-005 | The file comes from a newer HalfCube version. | Update HalfCube. The message names the file format of the file, the highest readable format and, if known, the version that wrote it. |
| HC-FILE-006 | HalfCube refused the file because its structure or a size does not meet the rules. | Open only files from sources you trust. The message names the limit that was exceeded. These include the size of a mesh file (256 MiB are allowed), the number of its triangles (5 million are allowed) and the number of pairs of bodies that could overlap (2000 are allowed). If a sketch has a connected group that is too large, it says “size of the largest connected group of a sketch for the solver”, with the number found and the number allowed (1500 are allowed), plus the advice to split the sketch or remove constraints that tie its parts together. For patterns that copy more than 25,000 values it says “number of values the patterns of a sketch copy”, followed by how many places such a pattern could have (see section 4.27). |
| HC-FILE-007 | The engine got stuck or crashed twice on this file. HalfCube will not open exactly this state again in this session. There are three variants: The file was not opened. Or it was already open and was closed again. Or a document from a backup stays open but shows no bodies. | Open an older backup of the file. If a sketch has very many connected constraints, split it into several sketches. Keep the document from a backup with **Save as…**. More is in section 21.2. |
| HC-FILE-008 | You wanted to choose a file with neither the extension `.stl` nor `.obj` where a mesh file is needed (for example when changing a mesh step). The file was not read, nothing was changed. | Choose an STL or OBJ file (see section 9.51). |
| HC-FILE-009 | By its content, the file you wanted to import is neither STEP, IGES, 3MF, STL or OBJ nor a HalfCube project, whatever its extension says. Nothing was changed. | Check that it is the right file (see section 14.9). |
| HC-FILE-016 | The calculation unit of HalfCube (the “engine”) did not read the file. | Wait a moment and open the file again. |
| HC-FILE-017 | The engine could not read the file you wanted to import: it is damaged, empty, holds no body or exceeds a limit. Nothing was changed. | The message names the reason or the limit under **Technical details**. Export the file again in the other program, if possible as STEP (see section 14.9). |
| HC-FILE-018 | The window **Import** does not take the file: together with the mesh files of the document the project file would become too large. Nothing was taken over. | Remove another mesh or simplify this one (see section 14.9). |
| HC-FILE-019 | The HalfCube project you wanted to import was not inserted: with it, your document would go beyond a limit (size, number of materials or appearances, depth of the components), or it could not be computed. Your document is unchanged. | The message names the limit, or the reason under **Technical details**. If it would be too deep, choose a component that lies higher under **Belongs to**. Otherwise open the project itself and simplify it (see section 14.9). |

In each of these cases the file on the drive stays unchanged. Except for the third variant of HC-FILE-007, it is not opened.

**When saving**

| Code | What happened? | What can you do? |
|---|---|---|
| HC-FILE-010 | There is not enough space on the drive. | Free some space or choose **Save as…** on another drive. |
| HC-FILE-011 | You have no permission to write at this place, or it is read-only. | Choose **Save as…** for another place. |
| HC-FILE-012 | The file name or path is not valid or too long, or the folder no longer exists. | Choose **Save as…** with another name or place. |
| HC-FILE-013 | Another program is using the file, also after several tries. | Close the other program and save again. |
| HC-FILE-014 | The system refused to write for another reason. | Try again or choose another place. The message names the system code. |
| HC-FILE-015 | The engine could not pack the document. Nothing was written. | Try again. If that does not help, restart HalfCube and report the error (see section 21.6). |
| HC-FILE-015 (document too large) | The heading reads “… could not be saved: the document is too large”. The sketches and steps of the document need more space than a project file holds (at most 12 MiB). HalfCube could not open a larger file again. The message names the size and the allowed size. Nothing was written: the previous file is unchanged, and your changes are still in the program. | Delete steps you no longer need, or undo the last changes, and then save again. If the document exceeds another limit, the message names it. Then make the document smaller. |
| HC-FILE-015 (mesh file missing) | The heading reads “… could not be saved: a mesh file is missing”. The mesh file of a step is no longer in the program. Without it the mesh would be lost in the saved file. The message names the steps. Nothing was written. | Open the step and choose the file again, or delete the step, and then save again (see section 9.51). |
| HC-FILE-015 (picture missing) | The heading reads “… could not be saved: a picture is missing”. A picture of an appearance is no longer in the program. Without it the picture would be lost in the saved file. Nothing was written. | Choose the picture in the appearance again or take it out, then save again (see section 14.4). |

**When exporting**

| Code | What happened? | What can you do? |
|---|---|---|
| HC-EXPORT-001 | There is not enough space on the target drive. Nothing was written. | Free up space or choose another drive when exporting. |
| HC-EXPORT-002 | You have no permission to write at this place, or it is write-protected. | Choose another place when exporting. |
| HC-EXPORT-003 | The file name or path is not valid or too long, or the folder is gone. | Choose another name or place when exporting. |
| HC-EXPORT-004 | Another program is using the file, even after several tries. | Close the other program and export again. |
| HC-EXPORT-005 | The system refused to write for another reason. | Try again or choose another place. The message names the system code. |
| HC-EXPORT-006 | The export could not be prepared: the file could not be made or handed over, or it would be larger than allowed (256 MiB for a geometry file, 16 MiB for a bill of materials). Nothing was written. | Try once more. If that does not help, restart HalfCube and report the error. If the file is too large, choose fewer bodies or a coarser mesh quality. |
| HC-EXPORT-007 | The engine could not make the file: it is not running right now, the chosen bodies are all mesh bodies for STEP or IGES, the model changed meanwhile, the sketch is not solved, or writing the format failed. Nothing was written. | The message says which of these applies. Wait until the engine is ready; choose 3MF, STL or OBJ for mesh bodies; fix the sketch's error in the timeline; or try again. If nothing helps, copy the details and report the error. |

**When 3D printing**

| Code | What happened? | What can you do? |
|---|---|---|
| HC-PRINT-001 | The drive of the cache folder does not have enough free space. The slicer was not started. | Free some space and try again. |
| HC-PRINT-002 | HalfCube may not write into its cache folder. | Check the permissions of the folder (Settings › Printing shows it) and try again. |
| HC-PRINT-003 | The cache folder cannot be created, or the path is too long. | Try again. If that does not help, click **Report a bug**. |
| HC-PRINT-004 | Another program still has the file of the last print open, usually the slicer. | Close the file in the slicer and try again. |
| HC-PRINT-005 | The system refused to write into the cache folder for another reason. | Try again. The message names the system code. |
| HC-PRINT-006 | The slicer could not be started: the program is gone, or the system refused to start it. The 3MF file is written anyway. | Open the file by hand through **Show file in folder**, or choose another program with **Choose another slicer…** (see section 14.10). |
| HC-PRINT-007 | The file for the slicer could not be made: the engine built no file, or it would be larger than 256 MiB. Nothing was written. | Try again. If the file is too large, choose fewer bodies or a coarser mesh quality. |
| HC-PRINT-008 | **Empty** could not delete all files of the cache folder, usually because one is open in the slicer. | Close the file in the slicer and click **Empty** again. |

**With videos**

With each of these errors no half file stays behind, and an older file with this name stays unchanged.

| Code | What happened? | What can you do? |
|---|---|---|
| HC-VIDEO-001 | There is not enough space on the drive, or it does not take a file this large. | Free up space or choose another drive. |
| HC-VIDEO-002 | You may not write here, or the place is write-protected. | Choose another place. |
| HC-VIDEO-003 | The file name or path is not valid or too long, or the folder is gone. | Choose another name or place. |
| HC-VIDEO-004 | Another program has the older file with this name open, often because it is playing it. | Close that program or choose another name. |
| HC-VIDEO-005 | The system refused to write for another reason. | Try again or choose another place. |
| HC-VIDEO-006 | The video would be larger than 64 GiB. | Choose a smaller size or export the animations one by one. |
| HC-VIDEO-007 | The video could not be handed to the part of the program that writes the file. | Try again. If that does not help, restart HalfCube and report the error. |
| HC-VIDEO-008 | The export ended before the video was complete. | Export the video again. |
| HC-VIDEO-009 | Size, frames per second or length do not go together. | Choose another size or export the animations one by one. |
| HC-VIDEO-010 | Your computer cannot write an H.264 video of this size. | Choose a smaller size or 30 frames per second. |
| HC-VIDEO-011 | The encoder (the part that packs the pictures into a video) failed, without the graphics card too. | Choose a smaller size or try again. If that does not help, report the error. |
| HC-VIDEO-012 | A picture could not be drawn, often because the graphics card is short of memory. | Close other programs that show 3D, or choose a smaller size. |
| HC-VIDEO-013 | The system reset the graphics card, for example because of a new driver. | Export the video again. Your document is not affected. |
| HC-VIDEO-014 | The engine did not answer when it was to move connected parts. | Play the animation once and export the video again. |

**Notices in the background**

| Code | Meaning |
|---|---|
| HC-FILE-020 | The automatic backup failed, or the document is too large to save (see section 20.7). |
| HC-FILE-021 | A backup could not be read, restored or deleted. It is kept where possible. As the notice **Some characters in names were replaced** it means: special characters in the backup were damaged, for example half an emoji. “�” now stands in their place, everything else is unchanged. As the notice **Some pictures of surfaces are missing** it means: the pictures of the surfaces named were already gone when the backup was written. Everything else is restored; choose the picture or the surface again. |
| HC-FILE-022 | A part from file was not connected, not given the new state or not detached. The message names the reason (see section 9.61). Your document is unchanged. |
| HC-FILE-030 | The lock file could not be created (see section 20.6). |
| HC-FILE-040 | A file command was not run because another change is still in progress, for example an open dimension field. Finish the input with Enter or Esc and try again. The document is unchanged. |

> [!NOTE]
> Next to a project file there can be a file whose name starts with `~` and ends with `.tmp`. It stays behind if HalfCube was ended abruptly while saving. Your actual file is not affected. You can delete the `.tmp` file.

## 20.9 What is stored where

- **Project files** lie where you save them, also on a network drive. HalfCube stores them nowhere else and sends them nowhere.
- **Rendered pictures** (see section 9.66) are in the project file, only once you have saved. Whoever gets the project gets them too. They are calculated on your computer.
- **Drawings** (see chapter 15) are in the project file, with their dimensions, texts and a logo of their own. A name or logo from the settings is copied into the project when a drawing is made. Whoever gets the project or the PDF sees what is in the title block.
- **Films** (see section 9.68) are not in the project file but in the local folder `%LOCALAPPDATA%\HalfCube Data\films`. It holds the finished pictures and a copy of what has to be calculated: shape and surfaces of the model, the motion, the texts and the name of the project. None of it leaves your computer. **Delete** removes a film.
- **Pictures you use as a pattern** (see section 14.4) are in the project file. Whoever gets the project gets them too. Only the picture and its colour profile are stored: place, time and camera data of a photo are not part of it.
- A **part from file** (see section 9.61) is stored completely in the project, together with the file name and sometimes the folder seen from the project. Whoever gets the project sees this.
- Where the files of such parts lie on your computer, HalfCube remembers in the file `linked-files.json` in the local folder `%LOCALAPPDATA%\HalfCube\session`. It holds full paths, does not leave your computer, and every uninstall deletes it.
- An imported STL or OBJ file is **saved inside the project file**. You do not need the original afterwards. Its former name and place are not saved.
- An **exported table** lies where you choose it in the save window. HalfCube stores it nowhere else and sends it nowhere.
- The **lock file** lies next to the project file. It holds the program name, a process number, the time of opening and a check mark. It does not hold your user name or the name of your computer; only your own HalfCube recognises from the check mark that the lock is yours. It disappears when you close the file.
- HalfCube creates the key for the check mark as `lock-key` in the data folder (`%APPDATA%\HalfCube`) the first time you open a file. It does not leave your computer. If you delete it, HalfCube creates a new one; a lock left behind by a crash is then once no longer recognised as yours, and HalfCube asks.
- The engine runs sealed off: it cannot read or change your files, start programs or go online. For that, Windows creates the folder `%LOCALAPPDATA%\Packages\halfcube.engine` at the first start. Uninstalling removes it.
- The **automatic backups** lie in the HalfCube data folder on your computer (`%APPDATA%\HalfCube\recovery`) and do not leave it.
- The **settings** lie in the file `settings.sqlite` in the same data folder (`%APPDATA%\HalfCube`). Updates leave them in place, and so does uninstalling as long as you leave **Also remove settings** unticked there (see section 18.4). To reset all settings to the defaults, quit HalfCube and delete the file.
- If the settings file is damaged, HalfCube puts it aside under the name `settings.damaged-<date>-<time>.sqlite` in the same folder and starts with the defaults. Nothing is deleted. After the start you see the notice “The settings could not be read” (HC-SETTINGS-001) once.
- If HalfCube cannot open or write the file, for example because the disk is full, the notice “Settings are not being saved” (HC-SETTINGS-002) appears. Your settings then apply until you quit. Changes are lost after that. Make room or check that you may write to the folder, and start HalfCube again.
- The files for **3D print** are in the cache folder `%APPDATA%\HalfCube\print-cache`, one per document; HalfCube deletes them after 30 days (see section 14.10). Which slicers it found and which one you chose, it remembers in the file `print-slicer.json` in the same data folder. The setup removes both on uninstall only if you tick **Also remove settings** (see section 18.4).
- The **remembered calculations** for faster opening are in the local folder `%LOCALAPPDATA%\HalfCube\session\saved-steps`, not in the data folder and never in the project file. They are encrypted, take at most 2 GB and can be deleted in the settings on the tab **Graphics** with **Empty** (see section 17.6).
- **Surfaces from the net** (see section 14.4): only when you click the search button does HalfCube ask Poly Haven. Poly Haven then sees the internet address of your connection, the name and version of the program and which surfaces are requested. Your search words stay on your computer. HalfCube keeps the list of finds only until you close it; only what you put on a part is in the project file.
- HalfCube sends no documents to the internet. A bug report contains none either, and it is only sent when you click **Send** (see section 21.6).

# 21 When something goes wrong

This chapter helps you when HalfCube shows a message or something does not work the way you expect. It explains how a message is built, what HalfCube repairs by itself, what helps when the 3D view has problems, what the most common messages mean and how to report a bug.

## 21.1 Understanding messages in the program

When there is a problem, HalfCube tells you what happened. Every message is built the same way:

1. **Headline with error code.** The headline says what did not work, and usually why. In the dialogs of the body functions (see section 9.15) it is short, for example “No preview possible”. There the reason is the first paragraph behind the arrow **Show details**. In brackets behind it is the **error code**, for example `HC-FILE-004`. An error code is a short label for exactly this problem. It helps you and us to name a problem without doubt. It is always visible.
2. **Explaining text.** It gives the reason in plain words and says what stayed **unchanged**. Usually it says: “The document stays as it was.” Often it also says what you can do, for example after “What helps:”.
3. **Details.** Click the arrow **Show details** to read the technical description. **Hide details** folds it again. The details are meant for bug reports. You do not need them to keep working.
4. **Copy.** The button **Copy** puts the whole message on the clipboard, including the folded details. A line with the error code, the HalfCube version, the operating system and the time is added. Afterwards the button briefly says **Copied**. If copying does not work, it says **Not copied**.
5. **Report a bug.** The button with the beetle opens the window for a bug report. The message is in it already, without file and folder names (see section 21.6). In narrow dialogs the button shows only the beetle. Quiet notices do not have it.

Some messages have more buttons, for example **Try again**.

Figure 304<!--abb:update-fehler-details--> shows a message with its details unfolded as an example.

There are two kinds of messages:

- **Error messages** have a red stripe on the left edge. They appear in a window that you end with **Close**, or at the place where something did not work.
- **Quiet notices** have a stripe in the colour of the theme and an info sign. They lie over the work area but block nothing. You can close them. An example is the notice “Automatic backup not possible” (see section 20.7).

The start of the error code tells you where the problem lies:

| The code starts with | It is about | More |
|---|---|---|
| `HC-FILE-` | Saving, opening, backup, lock file | Section 20.8 |
| `HC-PRINT-` | 3D printing: writing the file for the slicer, starting the slicer | Section 20.8 |
| `HC-UPDATE-` | Checking for and downloading updates, changing the channel | Section 19.8 |
| `HC-VIEW-` | The 3D view | Section 21.3 |
| `HC-RENDER-` | Rendering a picture | Section 9.66 |
| `HC-LAMP-` | Lamps | Section 14.4 |
| `HC-LIGHT-` | A 360° photo of your own as light | Section 9.64 |
| `HC-FILM-` | Rendering a film | Section 9.68 |
| `HC-SKETCH-` | A change in a sketch that was refused | Section 21.4 |
| `HC-EXTRUDE-` | The “Extrude” dialog | Section 21.4 |

| `HC-REVOLVE-`, `HC-SWEEP-`, `HC-LOFT-`, `HC-PRIMITIVE-`, `HC-HOLE-`, `HC-COIL-`, `HC-PIPE-`, `HC-PATTERN-`, `HC-MIRROR-`, `HC-WALL-`, `HC-EMBOSS-`, `HC-THREAD-`, `HC-THICKEN-`, `HC-CONSTRUCT-` | The dialog of the function: **Revolve**, **Sweep**, **Loft**, **Box**, **Cylinder**, **Sphere** and **Torus**, **Hole**, **Coil**, **Pipe**, **Pattern**, **Mirror**, **Rib** and **Web**, **Emboss**, **Thread**, **Thicken** and construction geometry | Section 9.31 |
| `HC-REPORT-` | Sending and saving a bug report | Section 21.6 |
| `HC-STEP-` | A failed step in the timeline | Section 21.4 |
| `HC-MAIN-` | An action in the main window, for example saving a view or deleting a step | Section 21.4 |
| `engine_…` (lower case) | The engine, that is the calculation | Section 21.2 |

## 21.2 The calculation restarts by itself

The **engine** is the part of the program that calculates. It computes the bodies and solves the sketches with their dimensions and constraints. It runs separately from the rest of HalfCube. If it fails, HalfCube itself stays open and your document stays in the program.

**What HalfCube does by itself**

- If the engine crashes, stops answering or loses its connection, HalfCube restarts it by itself.
- A window over the work area shows this. It is called **Restarting the engine** and shows the progress. It names the reason, for example “The engine crashed”, “The engine stopped responding” or “The connection to the engine broke”. The technical line below it is in English. Below that it says: “This happens automatically, you do not need to do anything.”
- When the engine is ready again, HalfCube sends it your document once more. The bodies are calculated again. You do not have to open or enter anything again. If the window names a step as the cause, section 9.50 helps.

**What you notice**

- A change that was running at exactly that moment can get lost. Then a message says that the sketch or the document is unchanged. For a sketch it reads “The engine did not solve the sketch” (`HC-SKETCH-ENGINE`). Repeat the input.
- In the “Extrude” dialog the message reads “The engine did not compute the preview” (`HC-EXTRUDE-ENGINE`). The preview comes back by itself after the restart. Your input is kept.
- While the engine is missing, buttons that need it are greyed out. The hint on the button reads “The engine is not ready right now.” Saving and opening also need the engine. If a message about them appears meanwhile, wait until the restart is done and try again (see section 20.8).

**If it does not help any more**

If HalfCube has restarted the engine three times within one minute and it fails once more, HalfCube no longer restarts it by itself. The window then shows **The engine is not available** and the message “The engine was restarted too often, automatic restarts stopped” (`engine_restart_limit`).

1. Click **Try again**. HalfCube starts the engine once more.
2. If that does not help, quit HalfCube and start it again.
3. If the problem keeps happening, click **Report a bug** in the message (see section 21.6).

Other messages of this kind are “The engine could not be started” (`engine_start_failed`), “The engine refused the connection” (`engine_refused`), “The geometry kernel self-test failed” (`kernel_selftest_failed`) and “The sketch solver self-test failed” (`solver_selftest_failed`). The **geometry kernel** calculates the bodies, the **sketch solver** solves the sketches. At the start HalfCube checks both with a small test. For these messages too, give **Try again** a chance and report the problem if it stays.

Only the browser demo loads its engine from the net. When no data arrives for 45 seconds it says “The engine does not arrive: no more data is coming in” (`engine_download_stalled`); a slow line is let finish. When the browser does not get done after the download it says “The browser does not get done setting up the engine” (`engine_compile_stalled`). **Try again** loads from the start.

**When a calculation takes long**

Most calculations are done in a moment. If one takes longer than 2 seconds, a notice appears at the bottom of the 3D view, above the navigation bar. It counts the seconds and has the button **Cancel**. A second line says what **Cancel** does. Figure 314<!--abb:engine-beschaeftigt--> shows the notice while the model is being calculated. It tells you what is running:

![The notice during a long calculation](bilder/engine-beschaeftigt.png)

| The notice says | What is running | What **Cancel** does |
|---|---|---|
| Computing the model … 3 s | The bodies are calculated again after a change. | It undoes the last change. |
| Computing the model … 3 s, with the addition “Cancel stops the computation. The document stays as it is and is not computed again.” | You have cancelled a calculation. HalfCube then brought back the state before it. Calculating that state takes long as well. | It stops the calculation. The document stays as it is. HalfCube does not calculate this state again by itself. |
| Solving the sketch … 3 s | The engine solves a sketch with its dimensions and constraints. | It discards the last change to the sketch. |
| Computing *file name* … 3 s | A document you have just opened is being calculated. | It closes the document again. The file stays unchanged. |
| Computing *file name* … 3 s, with the addition “Cancel stops the computation; the restored document stays open.” | A document from a backup is being calculated (see section 20.7). | It stops the computation. The document stays open so that nothing is lost. |
| The engine is computing … 3 s | Another calculation is running. | It cancels it. |

After the seconds the notice says how far the calculation is as soon as the engine reports it, for example “Step 212 of 545”. It counts the steps of the timeline. After them come the triangles for the display (“Body 12 of 315”). The interference check counts pairs of bodies (“Pair of bodies 12 of 240”). A large document may calculate as long as it needs while it keeps going. If the number stands still for a while, the engine is working on a heavy step. Rarely the number of steps jumps back once: HalfCube then goes through the timeline a second time to tell faces and edges apart.

**When saving takes long**

If saving takes longer than a second, a notice appears in the same place, for example “Saving Part.hcube … 3 s”. It counts the seconds and has no **Cancel** button. If the engine is still calculating, saving waits for it. The notice of the calculation then shows one more line: “The file is saved after that.”

To cancel a calculation:

1. Click **Cancel** in the notice.
2. The notice now shows **Cancelling …**. The button is grey.
3. Wait a moment. Most calculations stop at once.

Joining bodies and calculating the triangles for the display check in the middle whether you have cancelled. They therefore usually stop after a fraction of a second. Some partial steps, on the other hand, cannot be stopped in the middle: pulling a face up into a body, checking the result, calculating volume and surface area, merging equal faces and preparing the triangles. They run to the end first, and then the calculation stops. With very large or very fine parts that can take a while. If the calculation has not stopped after about 3 seconds, HalfCube restarts the engine. The status bar then says “The computation could not be stopped at once; the engine was restarted.” Your document stays in the program, as with any other restart of the engine. This does not count as a failed attempt (see the next section).

**When the same calculation does not finish**

If the engine got stuck or crashed twice at exactly the same state of your document, HalfCube does not try it a third time. Otherwise the engine would restart again and again. HalfCube refuses exactly this state until you quit the program. Every other state of the document is still calculated. You see a message with an error code. Your file on the drive always stays unchanged. There are five cases:

| Code | Headline of the message | What happened | What you can do |
|---|---|---|---|
| `HC-MAIN-026` | Change not computed: its computation does not finish | A change to the model or to a sketch stopped the engine twice. The message says whether it happened while computing the model or while solving a sketch. Nothing was saved. With a change to the model, your document with all the steps before is unchanged. With a change to a sketch, the change was not applied and the sketch is unchanged. | With a change to the model: Undo the last change (Ctrl + Z) or change it. With a change to a sketch: Try the change another way, for example with other values. Undo is not needed here, because the change was not applied. If the sketch has very many connected constraints (from about 2,000 on it gets very slow), spread them over several sketches. |
| `HC-MAIN-026` | Sketch not opened: its computation does not finish | You wanted to open a sketch for editing. The engine got stuck or crashed twice at exactly this state of the sketch. HalfCube does not open this state of the sketch any more. Your document is unchanged. Nothing was saved. | Undo the last changes to the sketch (Ctrl + Z) or open an older backup of the file. If the sketch has very many connected constraints (from about 2,000 on it gets very slow), spread them over several sketches. If it is an ordinary sketch, report the error (see section 21.6). |
| `HC-FILE-007` | *File name* was not opened: its computation does not finish | The engine got stuck or crashed twice while a file was opened. The document that was open before stays open. | Open an older backup of the file. If a sketch has very many connected constraints (from about 2,000 on it gets very slow), split it into several sketches. If it is an ordinary file, report the error (see section 21.6). |
| `HC-FILE-007` | *File name* was not opened: its computation does not finish (with the addition that the document was closed again) | The document was already open and was closed again. | As in the case before. |
| `HC-FILE-007` | *File name* is not computed: its computation does not finish | A document from a backup with unsaved work is not computed. It stays open so that nothing is lost, but it shows no bodies. | Keep it with **Save as…**. Then the same advice as above applies. |

If you stop a calculation yourself with **Cancel**, it does not count. This also applies when HalfCube has to restart the engine to do so. Only real hangs, crashes and errors of the engine count. A calculation of the model counts as a hang when it makes no progress for five minutes, that is, when it is stuck that long on a single step or body. How long the whole document takes does not matter. Solving a sketch counts as a hang after one minute.

HalfCube does not calculate again by itself a state that you cancelled yourself. This applies until you quit the program. It applies after a restart of the engine and also with **Undo** and **Redo**. The state stays as it is until you change something. Only another state is calculated again.

With **Show details** you see the message of the engine in English. With **Report a bug** you take it along into your report (see section 21.6).

## 21.3 The 3D view does not start or fails

HalfCube draws the 3D view with the graphics card of your computer. There are two ways to do this, called **graphics interfaces**: **WebGPU** and **WebGL 2**. HalfCube needs at least one of them. The message tells you whether they are available on your computer in a line like “WebGPU: available · WebGL 2: not available”.

Four error codes belong to these messages:

| Code | Headline of the message | What it means | What you can do |
|---|---|---|---|
| `HC-VIEW-001` | The 3D view could not start: the graphics interface is not available | Neither WebGPU nor WebGL 2 is available on this device. | Update the graphics driver and turn on hardware acceleration in the system. Then restart HalfCube. |
| `HC-VIEW-002` | The 3D view could not start: the graphics interface reports an error | WebGPU or WebGL 2 is there but could not be started. This is usually caused by the graphics driver or by hardware acceleration. | As for `HC-VIEW-001`. |
| `HC-HELP-001` | The manual could not be shown: its files are missing | The folder with the manual of the chosen language is not in this installation or cannot be read. | Reinstall or update HalfCube. |
| `HC-HELP-002` | The manual could not be opened in the browser | The system refused the call to the default browser. | Check that Windows has a default browser set and try again. The manual in the program is not affected. |
| `HC-VIEW-003` | The 3D view stopped: the connection to the graphics card was lost and could not be restored | The graphics card or its driver ended the 3D view, for example after a driver update, a driver crash or when graphics memory ran out. HalfCube restarted the view once by itself. That did not work. The model is not affected, only the display is missing. | Click **Restart 3D view**. If it stops again, update the graphics driver and restart HalfCube. |
| `HC-VIEW-004` | The 3D view could not be loaded: a program part could not be loaded | The program part that draws the 3D view could not be loaded. This is not caused by the graphics card. The model is not affected, only the display is missing. | Click **Reload**. If the error keeps happening, restart HalfCube. With an installed version, reinstalling helps otherwise (see chapter 18). |

The terms explained:

- A **graphics driver** is a program from the maker of your graphics card. It lets Windows and other programs use the graphics card.
- **Hardware acceleration** is the setting that allows programs to use the graphics card for drawing.

With `HC-VIEW-003` the layout of the views (see chapter 11) is kept when the view restarts.

> [!TIP]
> If the 3D view only stutters when you rotate, that is not an error. In the settings, on the tab **Graphics**, choose a lower **Quality level** (see section 17.1).

## 21.4 Messages for sketches, extrusions and files

These tables show the most common messages in the words HalfCube uses. In a message you see the names of your parts, for example “Sketch1” or “Rectangle 1”. In the tables they are replaced by three dots “…”.

### Sketches

If a change in the sketch is refused, the sketch stays unchanged. Figure 51<!--abb:mass-widerspruch--> in section 5.8 shows an example.

| Message | What it means | What you can do |
|---|---|---|
| Dimension contradicts the sketch (`HC-SKETCH-CONFLICTING`) | The value does not fit the dimensions and constraints that are already there. The dimension was not applied. The message names under “Contradicts:” what is in the way. | Choose **Add as reference dimension**. HalfCube then only displays the measured value and determines nothing. Or choose **Cancel**. Or first delete the dimension or constraint that contradicts. |
| A shape or constraint “not applied” (`HC-SKETCH-CONFLICTING` or `HC-SKETCH-REDUNDANT`), for example line, rectangle, circle, arc, slot, ellipse, text or pattern | The new shape or constraint contradicts the sketch, or it fixes what is already fixed. The message names “Contradicts:” or “Already determined by:”. | Check the dimensions and constraints that are named. First remove what contradicts or already fixes the same thing. Or do not add the new constraint. |
| Partly determined already: … The sketch is still solved. (field under the sketch palette) | A constraint or dimension repeats something that others already fix in part. This is no error (see section 5.6). | You need do nothing. If you want to get rid of the field, delete the constraint or dimension it names. |
| No matching constraints found. | The menu entry **Add constraints automatically** found nothing in the sketch that fits (see section 5.5). | You need do nothing. Set the constraints yourself. |
| The sketch cannot be solved with these dimensions and constraints (`HC-SKETCH-UNSOLVABLE`) | The sketch cannot be solved with this value. The sketch palette shows “Not solvable”. With an ellipse the reason can be that its two radii become equal to within a few millionths of a millimetre. The message then names the ellipse. | Press Esc. The old value comes back. Then type another value. |
| Over-defined (state in the sketch palette) | The value in the open field contradicts the sketch. | Enter opens the message. Esc brings the old value back. |
| The engine did not solve the sketch (`HC-SKETCH-ENGINE`) | The engine did not answer, for example because of a restart. The sketch is unchanged. | Try again (see section 21.2). |
| The sketch would be too large for the solver (`HC-SKETCH-SOLVER-GROUP`) | With this change so many parts of the sketch would be connected that the solver can no longer solve them in reasonable time. The message names the size and the allowed size. The sketch is unchanged. | Split the sketch into several sketches, or remove constraints that tie its parts together, such as constraints on copies of a pattern. |
| This change is not possible (`HC-SKETCH-INVALID`) | HalfCube refuses the change. The message names the reason. Examples: you wanted to delete a dimension that a formula still uses. You wanted to mirror a text or the copy of a pattern, put a copy of a pattern in a pattern again, draw a circle through three points on one line, or an ellipse with equal radii. You made a pattern with too many places or values (“With this source at most … places fit …”) or typed more than 360° for a circular pattern. This message also comes when nothing is left to mirror because everything lies on the mirror line (see sections 4.17, 4.21, 4.26 and 4.27). The title names what you did, for example “Ellipse not applied” or “Cannot mirror”. | Read the reason in the message. For a formula, first change or remove the formulas that the message names (see section 5.10). |
| The sketch cannot be solved this way (`HC-SKETCH-UNSUPPORTED`) | A constraint or pattern asks for something that HalfCube does not calculate this way, for example “Tangent” between two lines. Under “Involved:” the message names the elements. The change was not applied. In an opened file only this sketch step fails (see section 9.12). | Remove or change the constraints or patterns that are named. |
| This point is fully defined and cannot be moved. | A dimension or constraint holds the point. | If you want to move it, delete the dimension or constraint that holds it. |
| Already fixed: added as a reference dimension. Double-click the existing dimension to change it. | The sketch already determines this value. The new dimension only displays it. | To change the value, double-click the existing dimension. |
| There is no distance between these two: they touch or overlap. | There is nothing to dimension between the two things you chose. | Choose other things. |
| The edges of the face, the origin and the axes are fixed: added as a reference dimension. | You set a dimension only between fixed things. It determines nothing and is therefore a reference dimension. | Dimension an element of your own sketch (see section 8.4). |
| The edges of the face, the origin and the axes are fixed. The constraint needs an element of the sketch itself. | A constraint only between fixed things is not added. | Also choose an element of your own sketch (see section 8.4). |
| Finish the sketch to undo further. | In an open sketch, Undo only goes back as far as you worked in this sketch. | Click **Finish sketch**. Then Undo goes further. |

### Extrusions and timeline

Under the “Extrude” dialog, a problem shows a box with the headline “No preview possible” or “Extrusion not applied”. The error code starts with `HC-EXTRUDE-`. You see the reason under **Show details**. The messages in the table are these reasons. After “Extrusion not applied” the document stays unchanged.

| Message | What it means | What you can do |
|---|---|---|
| These values give no body (No preview possible) | The preview could not calculate a body from your input. | Change the distance or choose another area. |
| The distance is 0. Enter a length above 0 or drag the arrow in the view. | With the length 0 no step is made. | Type a length above 0 or drag the arrow in the view. |
| The distance must be greater than 0. | There is no negative length. | For the other direction use the button **Reverse direction**. |
| This face is not flat. Only flat faces can be extruded. | You chose a curved face. | Choose a flat face. |
| The sketch has no closed area yet that can be extruded. It stays open. | The lines of the sketch do not enclose an area yet. | Draw the lines so that their ends meet (see section 4.6). |
| The chosen area no longer exists because the sketch changed. | You changed the sketch after you chose the area. | Choose the area again in the view. |
| The face “…” no longer exists (`HC-EXTRUDE-REFERENCE_LOST`) | An earlier step removed the face the extrusion starts from. The field **Face** is red and says **Reference lost**. | Click another flat face in the view, or click **Choose again** first (see section 9.9). |
| The face “…” is cut into … pieces (`HC-EXTRUDE-REFERENCE_AMBIGUOUS`) | An earlier step split the face. The field says, for example, **Ambiguous: 2 pieces**, and the pieces are highlighted in the view. | Click the piece that is meant (see section 9.9). |
| The new part, or a piece of it, does not touch the body it should be joined to. A separate part would result in the body. | With the result “Join”, the new part does not meet the target body. | Set **Result** to **New body**, or change distance and direction. |
| The new part lies entirely inside the body it should be joined to. Joining adds nothing. | The new part lies entirely inside the target body. | Reverse the direction or change the distance. |
| There is no body yet that this could be applied to. | There is no body yet that something can be joined to. | Choose the result **New body**. |
| Choose the body the extrusion works on. | With “Join” the body to join to is missing. | Choose it in the dialog, in the row **Body to join to**. |
| This face belongs to a body that this step or a later step makes. | An extrusion can only take faces of bodies from earlier steps. | Choose a face of a body from an earlier step. |
| While a join is previewed, the body cannot be clicked. | With the result “Join”, the body cannot be picked in the preview. | Set **Result** to **New body** for a moment, choose the face and set it back. |
| The engine did not compute the preview (`HC-EXTRUDE-ENGINE`) | The engine was restarted. | Wait a moment. The preview comes back by itself (see section 21.2). |
| This extrusion is not possible (`HC-EXTRUDE-INVALID`) | HalfCube refuses the input. The message names the reason. | Read the reason in the message. |

A step in the timeline can fail when something earlier has changed. It is then marked in the **timeline** and in the **browser**. If you point at the mark with the mouse, you see the reason. At the bottom of the status bar it says, for example, “2 problems in the timeline”. The number also counts steps with a warning. A click on it opens the list of all affected steps. Their error codes start with `HC-STEP-`. Section 9.12 describes this in more detail.

| Message at the step | What it means | What you can do |
|---|---|---|
| This step builds on a step that failed. Beside it: “Cause: Extrude1”. | The step named there is the real error. This one only follows from it. | Fix the step named as the cause first. |
| The face, edge or corner this step refers to no longer exists at this point of the timeline because an earlier step removed it. | An earlier change removed the face. | Choose it again: for a sketch with **Choose sketch plane again** (see section 8.5), otherwise with **Choose again** in the menu of the step or by double-clicking the step (see section 9.9). |
| An earlier step cut the chosen face, edge or corner into several pieces, so it is not clear which one is meant. | An earlier change split the face into several pieces. | Choose the piece that is meant, as in the row before (see section 9.9). |
| This step builds on a suppressed step (…) and is therefore not computed. | The step named is suppressed. This is not an error. | Stop suppressing the step named (see section 9.11). |
| The chosen face is not flat. Sketches and extrusions only work on flat faces. | The face is curved. | Choose a flat face. |
| The face of the sketch has turned so far that its axes were aligned again. (Warning) | The sketch still lies on the face. Its axes have been aligned again. | Choose the sketch plane again to keep this alignment (see section 8.6). |
| Constraints or dimensions refer to edges of the face that no longer exist. They are left out. (Warning) | The edges no longer exist. HalfCube leaves these bindings out. | Add new constraints or dimensions if you need them. |
| The sketch would get too many projected points and curves (…): from the edges of the face it lies on and from their projections. | A sketch on a face takes only a limited number of edges and corners. | Choose another plane with **Choose sketch plane again**. |
| The geometry kernel could not compute this step. | The geometry kernel could not cope with these values. | Change the values of the step. |
| The result of this step is geometrically invalid and was not used. | The values do not give a valid body. HalfCube checks every result. | Change the values of the step. |
| The result of this step does not match the sketch (volume … instead of …) and was not used. | The calculated volume differs strongly from the expected one. HalfCube therefore does not use it. | Change the values of the step. |
| The geometry (…) reaches … from the origin. Every point of the model may be at most … from the origin in each axis. | Every point may be at most 500 metres from the origin in each axis. | Make the dimensions smaller or move the shape closer to the origin. |

### Input fields: numbers and units

These messages appear at a field into which you type a value. Section 20.4 explains which units HalfCube knows. The messages about formulas are in section 5.10. A single word that is neither a number nor a known name, for example “abc”, HalfCube reports as “not a number”.

| Message | What you can do |
|---|---|
| Please enter a value. | Type a number. |
| “…” is not a number. Examples: 40, 12.5 mm, 4 cm, 30°. | Type a number, with or without a unit. |
| HalfCube does not know the unit “…”. Lengths: mm, cm, m, in ("), ft ('). Angles: °, deg, rad. | Write one of the units named or leave it out (see section 20.4). |
| A length is expected here (mm, cm, m, in ("), ft (')), not “…”. Or: An angle is expected here (°, deg, rad), not “…”. | Use a length unit for lengths and an angle unit for angles. |
| The value must be greater than 0. | Type a value above 0. |
| The value must not be 0. | Type a value other than 0. |
| The value is too large. Lengths up to 500 m and angles up to 3600° are possible. | Type a smaller value. The length is given in the unit of the document. |

### Files and updates

The error codes `HC-FILE-001` to `HC-FILE-040`, `HC-EXPORT-001` to `HC-EXPORT-007` and `HC-UPDATE-001` to `HC-UPDATE-005` are listed with meaning and remedy in their own tables.

| Where the message appears | Where to find more |
|---|---|
| A file cannot be opened (`HC-FILE-001` to `-007`, `-016`), for example because it comes from a newer version (Figure 313<!--abb:datei-fehler-neuere-version-->) | Section 20.8 |
| A file cannot be imported (`HC-FILE-009`, `HC-FILE-017`, `HC-FILE-018`, `HC-FILE-019`, messages of the window “Import”) | Sections 20.8 and 14.9 |
| Saving fails (`HC-FILE-010` to `-015`), also because a mesh file is missing | Section 20.8 |
| Exporting fails (`HC-EXPORT-001` to `-006`) | Section 20.8 |
| Notices in the background: backup, lock file, file command (`HC-FILE-020`, `-021`, `-030`, `-040`) | Section 20.8 |
| The settings could not be read or are not being saved (`HC-SETTINGS-001`, `-002`) | Section 20.9 |
| “File is already open” | Section 20.6 |
| “HalfCube did not close properly” | Section 20.7 |
| Checking for or downloading an update or changing the channel fails (`HC-UPDATE-001` to `-005`) | Section 19.8 |

### Actions in the main window

If an action in the main window does not work, HalfCube shows a message with a code `HC-MAIN-…`. The headline names the action, for example “The unit could not be changed”, “Sketch could not be finished”, “View 1 could not be saved”, “The transparency could not be changed” or “The analysis could not be added”. The document stays as it was. Wait a moment until a running change has finished and try again. The details are under the technical details.

Ten messages of this group have a fixed cause:

| Message | What you can do |
|---|---|
| The view could not be saved: the document already has 100 views | 100 views is the most a document holds. Delete a view, then another one can be saved. |
| The analysis could not be added: the document already has 200 analyses | 200 analyses are the most it can hold. Delete one, then you can add another. |
| The sketch could not be started | The sketch is in the document, but the engine did not open it. Open it with a double-click in the timeline once the engine is ready. |
| Sketch could not be finished (`HC-MAIN-003`) | An error occurred while finishing the sketch. Check in the timeline whether your drawing is still complete (a double-click on the sketch opens it), and finish it again if needed. Ctrl + Z takes back the last change. |
| Extrude could not be started (`HC-MAIN-004`) | No extrusion was made. Choose the face or the sketch area again and start the extrusion again. |
| The extrusion could not be opened (`HC-MAIN-005`) | The extrusion is unchanged. Select it in the timeline again and open it again. |
| The analysis could not be calculated (`HC-MAIN-022`) | The engine did not calculate the analysis and the document is unchanged. The message appears under the properties of the analysis. The analysis is asked for again by itself as soon as the model changes. If that does not help, add the analysis again. The note “The engine does not know the body yet” is no error: the analysis goes on by itself as soon as the model is ready. |
| Line type not changed (`HC-MAIN-031`) | The line type of the selected elements could not be changed. The sketch is unchanged, the details name the reason. Wait a moment and choose the line type again (see section 4.28). |
| Change not computed: its computation does not finish (`HC-MAIN-026`) | The engine got stuck or crashed twice at this state. With a change to the model, undo the last change or change it. With a change to a sketch, try it another way; it was not applied (see section 21.2). |
| Sketch not opened: its computation does not finish (`HC-MAIN-026`) | The engine got stuck or crashed twice at this state of the sketch. Undo the last changes to the sketch or open an older backup of the file (see section 21.2). |

Every other error when opening a sketch is called “The sketch could not be opened” (`HC-MAIN-002`). The message says that the sketch was not opened and the document is unchanged: wait a moment until the engine is ready, and open the sketch again with a double-click in the timeline.

**Editing the steps of the timeline.** These codes belong to deleting, suppressing, rolling back, renaming, grouping and moving steps (see section 9.11) and to selection sets and isolating in the browser (see section 3.4). They appear only when an action really fails. A sketch that is open or a dialog that is running is no error. Then the status bar says what to do, and there is no code:

| Code | Headline of the message | What happened | What you can do |
|---|---|---|---|
| `HC-MAIN-027` | “…” cannot be deleted | A formula that would stay needs a value from the steps you want to delete. The message names the value and the formulas that need it. Nothing was deleted. | Change or remove those formulas first (see section 5.10). |
| `HC-MAIN-027` | “…” could not be deleted | The delete failed. The document is unchanged. | Try again. The details name the reason. |
| `HC-MAIN-028` | “…” could not be suppressed, or: The suppression of “…” could not be removed | The step stayed as it was. | As for deleting. |
| `HC-MAIN-029` | The marker could not be moved | The rollback marker stayed where it was. The document is unchanged. | As for deleting. |
| `HC-MAIN-030` | “…” could not be renamed | The name was not changed. | Try again. The details name the reason. |
| `HC-MAIN-032` | The steps could not be grouped | No group was made. The document is unchanged. | Try again. The details name the reason. |
| `HC-MAIN-033` | “…” could not be renamed (for a group) | The name of the group was not changed. | As above. |
| `HC-MAIN-034` | The group could not be dissolved | The group stayed as it was. | As above. |
| `HC-MAIN-035` | “…” could not be moved | The order stayed as it was. The document is unchanged. | As above. |
| `HC-MAIN-041` | There are 100 selection sets already (with another limit its number stands there) | A document holds at most 100 selection sets. No new one was made. | Delete a selection set, then you can make a new one. |
| `HC-MAIN-042` | The selection set could not be made | The set was not made. The selection and the model are unchanged. | Try again. The details name the reason. |
| `HC-MAIN-043` | The selection set “…” could not be renamed | The name stayed as it was. The selection set and the model are unchanged. | Try again. If it fails again, save and restart HalfCube. |
| `HC-MAIN-044` | The selection set “…” could not be replaced | The content of the set stayed as it was. | As above. |
| `HC-MAIN-045` | “…” could not be isolated (for a body, a sketch, a component or a selection set) | Isolating did not work. The model and the eyes in the tree are unchanged. | Try again. The details name the reason. |
| `HC-MAIN-046` | The selection set “…” could not be selected | Nothing was selected. The selection set and the model are unchanged. | As for `HC-MAIN-043`. |
| `HC-MAIN-047` | The selection set “…” could not be deleted | The set stayed in the document. | As for `HC-MAIN-043`. |
| `HC-MAIN-048` | The bodies of the selection set “…” could not be hidden | The eyes of the bodies stayed as they were. The selection set and the model are unchanged. | As for `HC-MAIN-043`. |
| `HC-MAIN-049` | The component could not be changed (when making, moving, dissolving, deleting one and so on) | The document was not changed. | Try again. The details name the reason. If it fails again, save and restart HalfCube. |
| `HC-MAIN-050` | “…” cannot be deleted (for a component) | The component and its content are unchanged. | The message names the reason. Remove it, then delete again. |
| `HC-MAIN-053` | The connection could not be made, or: The connection could not be changed (when moving, with limits, rest position, suppressing, linking, renaming or deleting) | The document was not changed. | Try again. The details name the reason. |
| `HC-MAIN-054` | The motion could not be checked | The check found nothing and changed nothing. The parts are back where they were before. | Try again. If it fails again, click **Report a bug**. |

If another change is still running, the status line says “A change is still running. Try again in a moment.” instead of showing a message.

**Model too large.** This code belongs to the calculation of the model. The message is called “Model not shown: it is too large” and names the size and the allowed size. The 3D view still shows the state before. Your document is unchanged, and nothing was saved.

| Code | What happened | What you can do |
|---|---|---|
| `HC-MAIN-051` | The engine calculated the model, but the list of its faces, edges and corners is too large for the display. | Undo the last change (Ctrl+Z) or reduce the number of faces, for example with fewer copies in a pattern or fewer bodies. |
| `HC-MAIN-051` | The document is too large for the engine. It was not calculated. | Undo the last change (Ctrl+Z) or split the document into several files. |
| `HC-MAIN-055` | The engine could not read the document. It was not calculated, the 3D view still shows the state before. | Undo the last change (Ctrl+Z) and click **Report a bug**. |

### Appearance and patterns

With these messages your part stays as it was.

| Code | Message | What you can do |
|---|---|---|
| `HC-SURFACE-001` | “… is not a picture that can be used” | Save the picture as PNG or JPG in an image editor and choose it again. |
| `HC-SURFACE-002` | “… is too large”. The message names the limit (see section 14.4). | Make the picture smaller, or delete appearances with pictures you no longer need in the window **Manage materials**. |
| `HC-SURFACE-003` | “… is damaged” | Open the picture in an image editor, save it again and choose it once more. |
| `HC-SURFACE-004` | “The appearance was not changed” | Try again. If it fails again, copy the message and report the error (see section 21.6). |
| `HC-SURFACE-005` | “No connection to Poly Haven” | Check the internet connection and try again. Everything on your computer works as always. |
| `HC-SURFACE-006` | “Poly Haven does not answer as expected” | The service is busy or cannot be reached. Try again later. |
| `HC-SURFACE-007` | “Poly Haven answers in an unknown form” | The service has changed. Check for an update (see section 19.3). |
| `HC-SURFACE-008` | “A picture arrived damaged” | Click the surface again. |
| `HC-SURFACE-009` | “The answer of Poly Haven is too large” | Choose another surface. |
| `HC-SURFACE-010` | “That did not work” | Copy the message and report the error (see section 21.6). |
| `HC-SURFACE-011` | “A great deal was requested just now” | Wait a minute and try again. |

## 21.5 Frequently asked questions

**Why are some buttons of the toolbar grey?**
A button is grey while its tool cannot do anything at the moment. The hint on the button names the reason, for example an open function such as extruding or an engine that is not ready yet (see section 21.2).

**I want to take a step out of the model for a while without deleting it.**
Suppress it: right-click the step in the timeline, then **Suppress**. **Stop suppressing** brings it back (see section 9.11). If you only want to hide a part of the timeline, drag the rollback marker in front of it.

**I press Del on a step, but nothing is deleted. The rollback marker does not move either.**
While a sketch is open or a dialog such as **Extrude** is running, HalfCube does not change steps. The status bar names the reason. Finish the sketch or the dialog and try again (see section 9.11). While a dialog is running, **F2** does not open the name field either. While a sketch is open, renaming still works.

**A formula turns red, or a dimension cannot be deleted.**
The message under the field names the reason. The most common ones are in section 5.10.

**I cannot extrude my sketch. What is wrong?**
A sketch can only be extruded if it has at least one closed area. The lines must enclose a shape. The hint on the button **Extrude** and the message in the dialog tell you what is missing (see section 21.4).

**A dimension is not applied. Why?**
The value contradicts the sketch. The dimension is not applied and the sketch stays as it was. You can add it as a **reference dimension** (see sections 5.4 and 5.8).

**Ctrl + Z does not go back any further.**
In an open sketch, Undo only goes back as far as you worked in this sketch. Click **Finish sketch**. While the dialog “Extrude” is open, first confirm it with **OK** or cancel it. If you are typing in a field, Ctrl + Z belongs to the field.

**HalfCube crashed. Is my work gone?**
No, usually not. HalfCube backs up your work automatically. At the next start it offers to restore it (see section 20.7).

**I cannot find my sketch after extruding.**
An extrusion from areas of a sketch hides that sketch. The eye in the **browser** brings it back (see section 9.7). Ctrl + Z also shows it again, but it takes the extrusion back with it.

**A body is see-through.**
The transparency is set per body. Right-click the body, choose **Transparency** and set the slider to 0% (see section 9.13). If several bodies are see-through, choose the entry **All opaque** in the menu **Display**.

**How do I look through all bodies for a moment?**
Hold the right Alt key (**Alt Gr** on a German keyboard). As soon as you let go, everything looks as before. If nothing happens, the focus is probably in a field or in a dialog. Click into the view first (see section 10.8).

**How do I see the part from the other side?**
Click **Opposite side**, the button directly below the button **Start view**. A second click takes you back. In a coupled view the button is dimmed (see section 10.5).

**How do I start the last command again?**
Press the **Space bar**, for example after a click into the view. It repeats the command you started last, in the tab **Body** and in the sketch each on its own. If nothing happens, a command is still running, or the focus is in a field, a menu, a dialog or on a button (see section 3.3).

**The number I type gives a different length than I expected.**
Without a unit, the unit of the document is used. Look in the **browser** under **Document settings** to see which unit is set. Or type the unit after the number, for example `40 mm` (see section 20.4).

**Can I open files from other programs, for example STEP or STL?**
In this version HalfCube opens and saves only its own project files with the extension `.hcube`. You bring files from other programs into a document with **File › Import…** (STEP, IGES, 3MF, STL and OBJ, see section 14.9). They become bodies there that you can keep working with. The same way you insert another HalfCube project as a component, as a copy or connected to the file (see section 9.61).

**My film takes very long. Is that normal?**
Yes. Every picture is calculated on its own, and a film can take many hours. Choose a smaller size, a lower quality or a shorter duration. You can **Pause** at any time and resume later (see sections 9.67 and 9.68).

**HalfCube does not check for updates.**
There is one of the reasons that the tab **Updates** of the settings names, for example a development build, a copy that is not installed, or the choice **Manually only** (see sections 19.4 and 19.8).

**Windows shows a warning when I install.**
The installer of HalfCube is not signed yet. Windows can therefore show a warning when you start it.

**Which version do I have?**
Click the “i” in the title bar. The window “About HalfCube” shows the version. **Copy version** puts it on the clipboard together with the technical details (see section 3.7).

**Where do I find arc, ellipse, spline, text and the other drawing tools?**
In the group menu of the group **Create** in the tab **Sketch** (see section 4.14).

**Why does the dialog “Insert text” not take my character?**
The font does not have this character. The red sentence in the dialog names it. Remove it or choose the other font (see section 4.25).

## 21.6 Reporting a bug

If you find a bug or something is missing, report it directly from the program. You need no account for this.

**How to open the window “Report a bug”:**

- **In an error message** with the button **Report a bug**. The message is then in the report already.
- **Without an error message** in “About HalfCube” (the “i” in the title bar) with the link **Report a bug**.
- **On the crash page** with **Report this error**. This page appears when the interface of HalfCube itself fails. The page and its window are always in English, so that they work even when nothing else does.

Figure 315<!--abb:fehler-melden-fenster--> shows the window with an example text.

![The “Report a bug” window with an example text](bilder/fehler-melden-fenster.png)

**To report a bug:**

1. Under **Subject**, write in a few words what does not work (at least 5 characters).
2. Under **What happened?**, write what you did and what happened instead (at least 10 characters).
3. If you know how to make the bug happen again, write it under **Steps to reproduce**. The field is optional.
4. If you are happy to answer questions, enter your Discord name or your e-mail address under **Reply to**. Without it the report stays anonymous.
5. Look at the report on the right. It is exactly the text that is sent. Untick under **What the report says too** whatever you do not want to send.
6. Click **Send**.

The window then shows the **report number**, for example `R-20261218-7K3QF`. Write it down if you want to come back to the report later.

**What is sent along:** the version and channel, Windows, the graphics card and its driver, the graphics path, the memory, the displays, the language and the most recent error codes since the start. If the geometry kernel runs in isolation, that is listed too. If you open the window from an error message, its text is added. In that text HalfCube replaces file names, folder paths, names from your document, your user name and the name of your computer with placeholders such as `<file>`. What you write yourself stays as you write it.

**Where the report goes:** it goes through a relay at Cloudflare into HalfCube’s Discord forum. Both companies are based in the USA. HalfCube never sends anything by itself.

> [!NOTE]
> Not every version can send reports yet. The window then has the buttons **Save as file …** and **Copy report** instead of **Send**. Until there is a version that can send, you can also post the copied report at `https://github.com/sushiflux/HalfCube/issues`. You need a GitHub account for that, and everyone can read it there.

**If sending does not work,** what you typed is kept. The message offers to copy the report or to save it as a file.

| Code | What happened | What you can do |
|---|---|---|
| `HC-REPORT-001` | There is no connection to the relay. | Check the internet connection and whether a firewall blocks HalfCube. |
| `HC-REPORT-002` | The relay did not answer in time. The report may have arrived all the same. | Try again. A second copy of a report does no harm. |
| `HC-REPORT-003` | Too many reports came in during the last minute or today. | Wait a minute. If that does not help, try again tomorrow. |
| `HC-REPORT-004` | The relay refused the report or answered something unexpected. | Check whether your network asks you to sign in first, for example in a hotel. |
| `HC-REPORT-005` | The report is too large. | Shorten the description or untick the error message. |
| `HC-REPORT-006` | The service takes no reports at the moment. | Save the report and try again later. |
| `HC-REPORT-007` | The report could not be saved as a file. | Choose another folder or copy the report. |
| `HC-REPORT-008` | An error occurred in HalfCube while handing over the report. | Copy the report and restart HalfCube. |

> [!NOTE]
> HalfCube does not accept code contributions from outside at the moment. Bug reports and ideas are welcome.

# 22 Licence and bundled components

HalfCube does not consist of its own code alone. It contains **components** from other projects, for example for the geometry. Each component has its own **licence**. A licence is the permission of the author to use a work under certain conditions. This chapter tells you which licence HalfCube is under, which components belong to it and where to find the full texts.

## 22.1 The licence of HalfCube

HalfCube is provided under the **PolyForm Shield License 1.0.0**. The licence permits free use, private and commercial, and changes for your own use. For example, you can sell parts you designed with HalfCube. Offering products that compete with HalfCube is excluded. There is no warranty.

The source code of HalfCube is public. Still, HalfCube does not call itself “open source”, because that term has a fixed meaning that this licence does not meet. The right word is “source-available”.

> [!NOTE]
> This is a plain summary, not legal advice. The licence text decides.

## 22.2 Where to find the texts

All licences are inside HalfCube itself. You do not need an internet connection for this.

1. Click the “i” in the title bar. The window “About HalfCube” opens on the tab **Info**.
2. The section **Licence** holds the summary. Click **Show licence text** to read the full text of the PolyForm Shield License.
3. Click **View NOTICE file** to read the file `NOTICE`. It contains the required notices, the additional permission for the bundled libraries (see section 22.3) and the note about the earlier versions under the GPL.
4. Click **Source code on GitHub** to open the public source code.

All components are on the tab **Licences**:

1. Open “About HalfCube” and switch to the tab **Licences**. You can also reach it with the link **Licences** below the sentence “Contains … under the LGPL-2.1” on the tab “Info”.
2. The list is sorted by area: **This program**, **Construction kernel**, **User interface** and **Program shell**. Type a name into the field **Search components** to find what you are looking for faster.
3. Click a component. You see its **licence**, the **copyright notice**, the **source** and below them the **licence text**.
4. Click **All components** to go back to the list.

The list shows only the components that are in the version you use.

## 22.3 The most important components

| Component | What HalfCube uses it for | Licence |
|---|---|---|
| Open CASCADE Technology (OCCT) | The geometry kernel. It calculates the bodies. | LGPL-2.1 with the Open CASCADE exception |
| planegcs | The sketch solver. It keeps the dimensions and constraints of a sketch. | LGPL-2.1 |
| Eigen | Maths library for the sketch solver. | MPL-2.0 |
| Blender Cycles | Calculates the photorealistic pictures and the films. | Apache-2.0, parts under BSD-3-Clause, MIT and Zlib |
| Embree, Open Image Denoise, oneTBB | Help to calculate the pictures: follow rays of light, remove noise, use all processor cores. | Apache-2.0 |
| OpenImageIO, OpenColorIO, OpenEXR, libpng, libjpeg-turbo and others | Picture files and colours in the picture program. | mostly BSD-3-Clause, MIT and similar |
| React, three.js and others | Interface and 3D view. | mostly MIT |
| Geist and Geist Mono | The fonts of HalfCube. | SIL Open Font License 1.1 |
| fontkit | Reads the outlines of the letters for the tool **Text**. | MIT |
| Electron, Chromium, Velopack, Microsoft Visual C++ runtime | Frame of the Windows program. | various, see the tab “Licences” |

The full list with the exact licences is on the tab “Licences”.

### Notice about the picture program

Pictures and films are calculated by a program of its own, `halfcube-render.exe`. It lies next to the engine of HalfCube and contains **Blender Cycles**, the picture renderer of Blender, without its parts under the GPL. HalfCube is not a product of the Blender Foundation and is not endorsed by it.

This notice applies to JPEG pictures: This software is based in part on the work of the Independent JPEG Group.

### Notice about Open CASCADE Technology

HalfCube makes use of, and is based on facilities provided by, the **Open CASCADE Technology** software (OCCT, https://dev.opencascade.org). OCCT is licensed under the GNU Lesser General Public License, version 2.1 (LGPL-2.1), with the Open CASCADE exception (version 1.0). This exception requires the accompanying documentation to say so. This is that notice. The licence text of OCCT is on the tab “Licences”, under the component “Open CASCADE Technology (OCCT)”.

The LGPL allows you to change the bundled libraries and to use HalfCube with the changed version. The file `NOTICE` adds a permission for this: you may change HalfCube for your own use, and you may reverse engineer it as far as that is needed to debug such changes. You find the source code through **Source code on GitHub**.

## 22.4 Name and logo

The name “HalfCube” and the logo are not part of the licence of the code. How you may use them is described in the file `TRADEMARKS.md` in the public source code (see section 22.2, step 4).

# 23 Appendix: keyboard shortcuts

This appendix lists all keyboard shortcuts of HalfCube, sorted by task. It contains only keys that the program knows in this version.

## 23.1 Keyboard shortcuts sorted by task

How to read the tables:

- **Ctrl** is the control key, **Shift** is the key for capital letters, **Del** is the delete key and **Backspace** is the key above the Enter key that deletes backwards. A plus between keys means: hold the first key and press the second.
- The letter and digit keys only work when no input field, dialog or menu is already using the keyboard. When you type into a field, the keys belong to the field.
- The shortcuts are also shown in the window “What can HalfCube do?” (see section 3.6) and in the hints on the buttons.
- The keys for commands (sketch, bodies, command search, selecting) are those of the preset **HalfCube**. On the tab **Keyboard** of the settings you can change them and give every command of the toolbar a key of its own (see section 16.13). The fixed keys (Space bar, digits, Ctrl shortcuts, Esc, Enter, Tab, Del, F2 and Alt) always stay the same.

### Files

| Key | What happens | Note |
|---|---|---|
| Ctrl + N | **New**: creates a new, empty document. | Works from anywhere in the window, but not while you type into a field. |
| Ctrl + O | **Open…**: opens a project file. | Like Ctrl + N. |
| Ctrl + S | **Save**: saves the document. | Also works while you type into a field. |
| Ctrl + Shift + S | **Save as…**: saves under a new name or in a new place. | Also works while you type into a field. |

Section 20.2 has more. If a dialog lies over the window, it keeps its keys.

### Help

| Key | What happens | Note |
|---|---|---|
| F1 | **Manual**: opens the panel at the fitting section, jumps there when it is open, and closes it when you are already there. | Works from anywhere in the window, also in the manual itself, but not while you type in a field. See section 3.9. |
| Esc | Closes an open card at a tool. | See section 3.9. |

### Undo and redo

| Key | What happens | Note |
|---|---|---|
| Ctrl + Z | **Undo**: takes back the last step. | Not while you type into a field and not in a dialog. In an open sketch it only goes back as far as you worked in this sketch. It does not work while the dialog “Extrude” is open. |
| Ctrl + Y | **Redo**: brings back the step you took back. | Like Ctrl + Z. |
| Ctrl + Shift + Z | Redo, like Ctrl + Y. | Like Ctrl + Z. |

### Repeat last action

| Key | What happens | Note |
|---|---|---|
| Space bar | **Repeat last action**: starts the command you started last again. In the tab **Body** these are **Sketch** and **Extrude**. In an open sketch they are **Line**, **Rectangle**, **Circle**, **Dimension** and the constraints. | Only when the focus is on the page or in the 3D view, for example after a click into the view. Not while a command is running or a menu is open. In fields, menus, dialogs, rows of the browser and on buttons the Space bar keeps its usual meaning. See section 3.3. |

### Drawing and dimensioning a sketch

These keys work while a sketch is open.

| Key | What happens | Note |
|---|---|---|
| L | Chooses the tool **Line**. | Not while a value is being typed. |
| R | Chooses the tool **Rectangle**. | Like L. |
| C | Chooses the tool **Circle**. | Like L. |
| D | Chooses the tool **Dimension**. | Like L. |
| A | Chooses the tool **Arc by 3 points**. | Like L. |
| P | Chooses the tool **Polygon inside (in a circle)**. | Like L. |
| B | Chooses the tool **Fit point spline**. | Like L. |
| T | Chooses the tool **Trim**. | Like L. |
| O | Chooses the tool **Offset**. | Like L. |
| M | Chooses the tool **Mirror**. | Like L. |
| F | Chooses the tool **Fillet**. | Like L. |
| J | Chooses the tool **Project**. | Like L. Outside a sketch these letters start nothing. For Point, Slot and the other tools you can assign a key yourself (section 16.13). |
| Digit, comma, point, plus or minus | Starts typing a value when a drawing tool waits for the next point. | Then you write the number and, if you like, the unit (see section 20.4). |
| = | Starts a formula in the same field. | After Tab the first letter of the formula is enough (see section 5.10). |
| Tab | Moves to the next field, for example from **Length** to **Angle**. | While drawing a line or a rectangle. |
| Enter | Accepts the typed value. | In the dimension field and in the fields while drawing. |
| Enter | Finishes a spline and makes it. | With **Fit point spline** and **Control point spline**, when no field is open. |
| Enter | Makes the text. | In the dialog **Insert text**, like **OK**. |
| Enter | Makes the change. | With the tools of the group **Modify** that have values: Fillet, Chamfer, Offset, Move / Copy, Scale and Edit pattern (see chapter 6). |
| Tab | Changes to the next field. | With Chamfer, Move / Copy and Edit pattern. |
| Esc | Takes back what is not confirmed yet. A second Esc switches the tool off. | With the tools of the group **Modify** (see section 6.1). |
| Del or Backspace | Deletes the selected parts of the sketch. | Not while a field is open. |
| E | Finishes the sketch and starts **Extrude** with it. | See section 9.1. |

### Copying and pasting

| Key | What happens | Note |
|---|---|---|
| Ctrl + C | Copies the chosen bodies or, in an open sketch, the chosen sketch elements. | Only with the focus on the page or in the 3D view, not in a field, menu or dialog (see section 9.45). |
| Ctrl + V | Pastes the copy where the pointer points. | Like Ctrl + C. One step for undo. |

### Creating bodies

| Key | What happens | Note |
|---|---|---|
| E | Starts **Extrude**. What you selected beforehand is used at once. From an open sketch, E finishes the sketch and turns the view to 3D. | Not while a field, a dialog or a menu is using the keyboard. |
| Enter | Confirms the dialog “Extrude”, like **OK**. | Not when a button has the focus. Then Enter triggers the button. |
| Esc | Cancels the dialog “Extrude”. | See section 9.6. |

### Moving the view and saved views

| Key | What happens | Note |
|---|---|---|
| 1 to 9 and 0 | Jumps to the saved view on this key. Also works for the number keys on the right. | Not while a sketch tool is running, because numbers are typed there (see section 11.2). |
| Ctrl + 1 to 9 and 0 | Saves the current camera on this key. | Also works in the sketch. |
| Shift + arrow left or right | Turns the view by 90° about the vertical axis. | Only when the view is a standard view (see section 10.5). |
| Ctrl + Shift + arrow | Tips the view to the neighbouring view in the direction of the arrow. | Like the previous row. |
| Alt + left arrow | Goes back to the previous view. Also works with the back button of the mouse. | Not while a step of the timeline has the focus, then it moves the step (see section 10.1). |
| Alt + right arrow | Goes to the next view. Also works with the forward button of the mouse. | Like the previous row. |
| Ctrl held while orbiting | Turns the view in steps of 15°. | Shift when your combination for orbiting contains Ctrl or Alt Gr. |
| Esc | Ends the mode **Orbit**, **Pan** or **Zoom** of the view bar. | See section 10.3. |
| Alt + mouse wheel | Switches between the hidden hits under the pointer. | Only when **Select through** is on and there are several hits (see section 12.6). |
| Alt Gr (right Alt key) held | Shows all bodies see-through for as long as you hold the key. | Only a display. Not while the focus is in an input field, a choice field or a dialog (see section 10.8). |
| Enter or Space | Aligns the view to the axis end that has the focus. | Keyboard use of the axis navigator (see section 10.5). |
| Enter or Space on the button **Opposite side** | Shows the part from the opposite side. | Reach it with Tab. Without effect in a coupled view (see section 10.5). |

### Searching for commands

| Key | What happens | Note |
|---|---|---|
| S | Opens the **command search** at the mouse pointer. | Not while you type into a field and not while a dialog or a menu is open (see section 10.13). With Ctrl, Alt or Shift, S is another shortcut. |
| Arrow up or down | Walks round the list of the command search. | Only while the list is open. |
| Enter | Runs the marked entry. | A grey entry does nothing. |
| Esc or Tab | Closes the list without doing anything. | The focus goes back to where it was. |

### Ring menu (holding the right mouse button)

| Key | What happens | Note |
|---|---|---|
| Hold the right mouse button | Opens the ring menu at the pointer. | Only in the 3D view and only with the mouse (see section 10.12). A short click does not open it. The mouse button can be changed (see section 16.10). |
| Arrow keys | Walk through the six fields, the centre and the list of the ring menu. | Only while the ring menu is open. |
| Home or End | Jumps to the first or the last entry. | Only in the open ring menu. |
| Enter or Space bar | Chooses the marked entry. | Only in the open ring menu. The Space bar then does not repeat the last action. |
| Esc or Tab | Closes the ring menu without choosing. | The focus goes back to where it was. |

### Selecting

These keys work while no sketch and no dialog “Extrude” is open and no plane is being chosen.

| Key | What happens | Note |
|---|---|---|
| W | Switches the **Selection mode**: Window, Freehand, Paint. | See section 12.2. |
| Shift + F | Opens the menu of the **Selection filter**. | See section 12.3. |
| Shift + X | Switches **Select through** on or off. | See section 12.5. |
| [ and ] | Makes the brush of the selection mode **Paint** smaller or bigger. | See section 12.2. |
| Esc | Cancels dragging a selection frame. Without dragging, it clears the selection. | Not while you type into a field. |

### Additional keys of the preset “Fusion-like”

These keys only work when you chose the preset **Fusion-like** on the tab **Keyboard** (see section 16.13).

| Key | What happens | Note |
|---|---|---|
| H | Starts **Hole**. | In 3D, without an open sketch. |
| Q | Starts **Press/Pull**. | Like H. |
| F | Starts **Fillet**. | Like H. |
| M | Starts **Move/Copy**. | Like H. |
| I | Starts **Measure**. | Like H. |

### Browser and lists

These keys work when a row in the **browser** has the focus (for example after you clicked it).

| Key | What happens | Note |
|---|---|---|
| Arrow up or down | Moves to the row above or below. | |
| Arrow right or left | Unfolds or folds the row. | On an unfolded row, arrow right jumps to the first row below it. |
| Enter or Space | Opens or selects the row. | |
| V | Shows or hides the eye of the row. | For rows with an eye: origin, sketches, analyses (see section 4.3). |
| F2 | Renames the row. | In the lists **Views**, **Analyses** and **Selection sets** and for sketches and bodies (see section 9.11). For sketches and bodies the field does not open while a dialog such as **Extrude** is running. The status bar names the reason. |
| Del | Deletes the row after asking. | In the lists **Views**, **Analyses** and **Selection sets** and for sketches and bodies. Ctrl + Z brings back a deleted view or a deleted step with its dependent steps. |
| Menu key or Shift + F10 | Opens the context menu of the row. | Like a right-click. |

In menus, the arrow keys move through the entries, Enter chooses an entry and Esc closes the menu.

### Moving and docking panels

These keys apply when the header of the **browser** or the **sketch palette** or a divider has the focus. You reach both with Tab (see section 3.8).

| Key | What happens | Note |
|---|---|---|
| Enter, menu key or Shift + F10 | Opens the panel's menu **Dock at …**. | On the header. Like a right-click. |
| Left or right arrow | Moves the divider by 8 pixels. | With Shift by 32 pixels. |
| Home or End | Makes the column as narrow or as wide as possible. | On the divider. |
| Esc | Cancels dragging a panel. | Everything stays as it was. |

### Timeline

These keys work when a step in the **timeline** or the rollback marker has the focus. You reach both with Tab (see section 9.11).

| Key | What happens | Note |
|---|---|---|
| F2 | Renames the step. | The step must have the focus: click it. While a dialog such as **Extrude** is running, the field does not open. The status bar names the reason. While a sketch is open, renaming works. |
| Del | Deletes the step and everything that builds on it, after asking. | Like F2. Ctrl + Z brings everything back. While a sketch is open or a dialog is running, Del deletes nothing and does not ask. The status bar names the reason. |
| Menu key or Shift + F10 | Opens the menu of the step. | Like a right-click. |
| Arrow left or right (also up or down) | Moves the marker by one step. | The marker must have the focus. Each key press is one step for undo. While a sketch is open or a dialog is running, the marker does not move. The status bar names the reason. |
| Home or End | Moves the marker to the start or to the end. | Like the arrow keys. |
| Esc | Cancels dragging the marker with the mouse. | The marker stays where it was. |

### Drawing

These keys apply in the **Drawing** workspace (see chapter 15).

| Key | What happens | Note |
|---|---|---|
| Arrow keys | Pan the sheet. If a view or a dimension is chosen, they move it. | With Shift in larger steps. |
| Plus or minus | Zoom in or out. | |
| 0 or Home | Shows the whole sheet. | |
| Tab | Goes to the edges, dimensions and fields. | With the tool **Dimension** and in the title block. |
| Enter | Picks an edge, sets a dimension or keeps a text. | |
| Del or Backspace | Deletes what is chosen. | |
| Esc | Cancels step by step: first the text, then the started choice, then the tool, then the selection. | |

### Animation

These keys work in the **Animation** workspace (see section 9.59).

| Key | What happens | Note |
|---|---|---|
| P | Play or pause. | Can be changed on the tab **Keyboard**. |
| Arrow left or right | Moves the chosen bar or the play head by 0.1 seconds. | Not in a field. |
| Delete | Deletes the chosen bar. | Ctrl + Z brings it back. |
| Esc | Cancels dragging or typing, stops playing, clears the choice. | One press per step. |

### Esc, Enter and Tab

These three keys have a fixed meaning depending on the situation.

| Key | What it does |
|---|---|
| Esc | Ends the innermost thing that is open, step by step. In a sketch it first discards an open input or a shape that has been started. The next press ends the tool. Then it clears the selection. It also cancels: choosing the sketch plane, the dialog “Extrude”, dragging in the view, the transparency preview (the old value comes back) and renaming. It closes menus and windows. In the dialog “Save changes?” it is **Cancel**. |
| Enter | Accepts what you typed: a value in the sketch, a name when renaming, the dialog “Extrude” or the dialog “Insert text”. It also finishes a spline in progress. |
| Tab | While drawing, it moves to the next field (for example from **Length** to **Angle**). In windows and menus it jumps to the next control. |

> [!NOTE]
> In the sketch, a short right-click works like Esc: it cancels what is not confirmed yet (see section 4.12). If you hold the right button, the ring menu opens (see section 10.12).
