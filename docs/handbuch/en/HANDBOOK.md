---
title: "HalfCube"
subtitle: "Handbook"
tagline: "A guide for everyone who works with HalfCube"
status: "Draft"
copyright: "© 2026 SushiFlux"
lang: "en"
---

# 1 About this handbook

HalfCube is in early development. This handbook describes what the program can do today. It is not complete yet and grows with the program. So far it covers how HalfCube keeps itself up to date, how you save, open and recover files after a crash, and which licence it is under.

# 2 Updates and “What’s new”

An **update** is a newer version of HalfCube. The Windows program finds updates by itself, downloads them in the background and installs them after your click. You do not have to look for an installer file.

## 2.1 Where HalfCube is installed

The setup installs HalfCube for your user account only, into the folder `%LOCALAPPDATA%\HalfCube`. You do not need administrator rights for this. Updates do not need them either.

## 2.2 The dot on the “i”

On the right of the title bar of HalfCube there is an “i”. It opens the window “About HalfCube”. When there is something to say about updates, the “i” shows a small mark at its top right corner. The “i” itself stays the same size. The hint text appears when you point at the “i” with the mouse. Figure 1 shows the “i” with the dot for “Update available”.

![The dot on the “i” in the title bar](bilder/update-info-punkt.png)

| Mark on the “i” | Meaning | Hint text |
|---|---|---|
| No mark | Nothing new. | – |
| Filled dot | An update is available. | Info · Update available |
| Thin ring that fills up, plus dot | The update is downloading. | Info · Downloading update 42% |
| Ring with a check mark | The update is downloaded and verified. Only the restart is left. | Info · Update ready |
| Empty ring | The update installs when you quit HalfCube. | Info · Update installs when you quit |
| Warning triangle | A manual check or the download failed. | Info · Update check failed or Info · Update failed |

Figure 2 shows the marks from left to right in the order of the table: dot, ring with dot, ring with check mark, empty ring, warning triangle.

![The marks on the “i” in all states](bilder/update-info-zustaende.png)

The warning triangle stays until a check or download succeeds. If a check that HalfCube started by itself fails, for example because you have no internet, HalfCube shows nothing.

## 2.3 How to check for updates

HalfCube also checks by itself (see section 2.4). You can check yourself at any time:

1. Click the “i” in the title bar. The window “About HalfCube” opens on the tab “Info”.
2. At the top is the card “Updates”. Click **Check for updates** there. The button is always there.
3. Wait a moment. While HalfCube checks, a small circle turns inside the button.

Afterwards the card shows what HalfCube found:

- **HalfCube is up to date:** You have the newest version. Below it you see when HalfCube last checked.
- **Update available:** A newer version exists. The download starts by itself (see section 2.5).
- **Update check failed:** See section 2.8.

Below the card are two links: **Show what’s new** and **Update settings**. Figure 3 shows the card in four states: update available, downloading, update ready and failed.

![The card “Updates” in “About HalfCube”](bilder/update-karte-zustaende.png)

## 2.4 How often HalfCube checks for updates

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

Figure 4 shows the tab with the default.

![Settings, tab “Updates”](bilder/update-einstellungen.png)

With every choice, **Check for updates now** (on the tab “Updates”) and **Check for updates** (in “About HalfCube”) always work.

The tab also shows:

- the **channel** of your installation. It is set when you install and cannot be changed here. The channels are “Nightly”, “Beta” and “Release”. You only get updates from your channel.
- the **installed version** and when HalfCube last checked.

> [!NOTE]
> When it checks, HalfCube asks the update server on GitHub for the list of versions. HalfCube sends neither your designs nor personal details. This is a general property of every internet request: the server that answers it sees the internet address of your connection. On your computer HalfCube stores only the setting and the time of the last check.

## 2.5 What happens when an update is found

When a check finds an update, HalfCube downloads it **right away in the background**. You keep working as usual. You do not have to click anything.

1. HalfCube downloads only the **changes** between your version and the new one. That is usually little. Only when this is not possible does it download the complete package.
2. Then HalfCube checks the file with a **checksum** (SHA-256). A checksum is a fingerprint of the file. It shows that the file is complete and unchanged.
3. Only when the checksum matches does HalfCube show “Update ready”.

You see the progress on the ring around the “i” and in the card “Updates”. There you can choose **Show progress**. The window “Update” opens. It shows:

- your **installed** version on the left and the **new** one on the right, each with its channel,
- the size of the download and whether it is only the changes,
- under the heading “What’s new in …” with the version number, the **new features of the new version** as a list you can scroll, sorted by area,
- below it the link **Show all changes** (see section 2.9).

Figure 5 shows the window when the update is ready.

![The window “Update”](bilder/update-fenster.png)

**Later** closes the window. The download goes on.

> [!NOTE]
> A downloaded update is **never installed by itself**, not even at the next start. It waits until you start it yourself.

## 2.6 Installing the update

When the “i” shows the ring with a check mark, the update is ready. You have two ways.

**Restart now:**

1. Click **Restart now** in the card “Updates”. You also find the button in the window “Update”.
2. If the open document has unsaved changes, a warning appears. For an update HalfCube restarts without asking, and the changes would be lost. The warning names the document and the number of steps in the timeline. Save first (see chapter 3) if you want to keep them.
3. In the warning (see Figure 6), choose:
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

## 2.7 If you have not updated for a while

If you have not updated HalfCube for a while, that is no problem. You get the newest version directly, not one version after another. The window “Update” shows what is new in this newest version. What was added earlier, you see through the link **Show all changes**.

## 2.8 When something goes wrong

When an error occurs, HalfCube shows a message with an error code. The installed version stays unchanged and keeps working. Click **Details** in the card to see the complete message. **Copy** puts it on the clipboard, for example for a report to the developers. Figure 7 shows the message after a checksum error.

![The complete error message with details](bilder/update-fehler-details.png)

| Code | What happened | What you can do |
|---|---|---|
| HC-UPDATE-001 | The check failed. The update server did not answer, or its answer was unreadable. | Check your internet connection, firewall and proxy. Click **Try again** or **Check for updates**. |
| HC-UPDATE-002 | The checksum of the downloaded file does not match. The file is damaged or was changed. HalfCube does not use it. It stays behind as an unfinished file, and the next successful download replaces it. The installed version stays unchanged. | Click **Try again**. HalfCube then first asks the update server again. |
| HC-UPDATE-003 | The download was interrupted, or the file could not be saved. | Check your internet connection and free disk space. Click **Try again**. |
| HC-UPDATE-004 | The downloaded update could not be applied. HalfCube could not start the installation. | Try the restart again, or choose **Install on quit**. |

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

## 2.9 “What’s new” and “All changes”

The window “What’s new” shows what is new in the version you are running now. It shows only this one version. At the top are the version number, a badge for the channel (Nightly or Beta; a release version has no badge) and the date of the entry, for example 2026-11-27. Below, the changes are sorted by area, for example “Sketch” or “Bodies”. A coloured badge before each line names the kind of change: New, Changed, Fixed, Security, Removed or Deprecated. If the entry is long, you scroll inside the window.

**By itself:** After an update, the window opens at the first start of the new version (see Figure 8).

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

At the top, the window says how many versions it contains. Below, every version is listed, the **newest first**. Each has its version number, its date and its changes, sorted by area and with the coloured badges. Figure 9 shows it. You scroll inside the window. The close button, the Esc key or a click next to the window closes it.

![The window “All changes”](bilder/update-alle-aenderungen.png)

If you open the window from “What’s new”, it shows all versions of your channel that are built into HalfCube. It needs no internet connection for that. If you open it from the window “Update”, it shows the versions from the description of the new update.

# 3 Files: saving, opening, recovering

A **document** is what you work on in HalfCube: sketches, bodies, dimensions and the unit. You save it in a **project file**. It has the extension `.hcube`. This chapter shows how to save and open project files, what happens to your work after a crash, and what the messages mean.

## 3.1 The most important points

- All file commands are in the **File** menu at the left of the title bar.
- A dot on the document tab shows that there are **unsaved changes**.
- HalfCube backs up your work **automatically** in the background. After a crash it offers to restore it at the next start.
- If someone else has the same file open, HalfCube warns you.
- HalfCube does not open a file from a newer HalfCube version. It shows a message with an error code instead.

## 3.2 The “File” menu

Click **File** in the title bar, to the right of the name HalfCube. Figure 10 shows the menu.

![The “File” menu](bilder/datei-menue.png)

| Entry | Shortcut | What happens |
|---|---|---|
| New | Ctrl+N | Creates a new, empty document. |
| Open… | Ctrl+O | Opens a project file that you choose in the file window. |
| Save | Ctrl+S | Saves the document to its file. If it has none yet, you are asked for a name and a place. The entry is grey when there is nothing to save. |
| Save as… | Ctrl+Shift+S | Saves the document under a new name or in a new place. The document then belongs to the new file. |

On the welcome screen you can also open a file with **Open project**.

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

## 3.3 The dot on the document tab

The document tab shows the file name. A document without a file is called “Untitled”. A **dot** appears after the name as soon as you have changed something that is not saved yet. It disappears after saving. Figure 11 shows the tab with the dot. If you point at it with the mouse, you read “Unsaved changes”.

![The document tab with the dot for unsaved changes](bilder/datei-tab-punkt.png)

## 3.4 The unit of the document

Every document has a **length unit**: millimetres, centimetres, metres, inches or feet. It decides in which unit you see and enter lengths. The unit belongs to the document and is saved with it. New documents start with millimetres.

To change it:

1. In the **Browser** on the left, open the entry **Document settings** if it is closed.
2. In the row **Units**, click the selection field. Figure 12 shows the open list.
3. Choose a unit. The tick marks the chosen one.

![The unit of the document in the browser](bilder/datei-einheiten.png)

The dimensions of your body do not change. Only the display and the input change to the other unit. For example, 25.4 millimetres become 1 inch. Changing the unit counts as a change to the document: the dot appears on the tab, and you save it with the rest.

Lengths and coordinates go up to 500 metres. If you enter a larger value, the field tells you the largest value allowed, in the unit of the document. HalfCube does not open a file that goes beyond this limit (or another size limit). You then see `HC-FILE-006`, and the message names the limit that was exceeded.

> [!NOTE]
> This is the only setting you find in the browser instead of in the settings. It belongs to the document, not to the program.

## 3.5 “Save changes?”

HalfCube asks before unsaved changes could be lost: with **New**, with **Open…** and when you close the window. Figure 13 shows the question.

![The question “Save changes?”](bilder/datei-speichern-fragen.png)

The question names the document and says what happens next: a new document, the choice of a file, or HalfCube closing. You have three choices:

- **Save:** The document is saved, then it carries on. If it has no file yet, HalfCube asks for a name and a place. If you cancel that window, it does **not** carry on and your changes stay.
- **Don’t save:** The changes are lost. This cannot be undone.
- **Cancel:** Nothing happens. The Esc key does the same.

## 3.6 “File is already open”

When you open a file, HalfCube creates a small, hidden **lock file** next to it. It is named like the project file, with `~$` in front and `.lock` at the end. It tells other HalfCube sessions: this file is open right now. HalfCube removes it again when you close the file.

The lock **prevents nothing**. It only warns. If you want to open a file that someone else has open, you see the message in Figure 14. It names the file, the user, the computer and the time.

![The warning “File is already open”](bilder/datei-bereits-geoeffnet.png)

- **Cancel** (preselected): The file stays closed. This is usually right.
- **Open anyway:** You open the file anyway. Then both sides can save and overwrite each other’s changes.

**When does “Open anyway” make sense?** When the lock is stale. This happens when HalfCube crashed on the other computer and the lock file stayed behind. If in doubt, ask whether the file is really open there.

A stale lock from **your own** computer, for example after a crash, is taken over by HalfCube without asking.

The same warning appears when you save and the file has been locked elsewhere in the meantime. There the button is **Save anyway**.

If HalfCube cannot create a lock file, for example in a read-only folder or on a network share, a notice with the code HC-FILE-030 appears. You can keep working and saving. But others who open the file at the same time are not warned.

## 3.7 After a crash: restoring

While you work, HalfCube backs up your document **automatically**:

- The backup is made as soon as you have changed nothing for three seconds. If you work without a pause, it is made after one minute at the latest.
- A backup is made only if there are unsaved changes.
- Your project file stays untouched. The backup lies in the HalfCube data folder on your computer.
- When you save or discard the changes, HalfCube deletes the backup.

If you close HalfCube normally, no backup stays behind. If HalfCube crashes or is ended abruptly, for example by a power cut, it shows the window in Figure 15 at the next start.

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

## 3.8 Error messages when saving and opening

Each message names the file and an error code. **Copy** puts the whole text on the clipboard so that you can pass it on. A failure **never** leaves a file half overwritten: the existing file stays unchanged, and your changes stay in the program. Figure 16 shows the message for a file from a newer version as an example.

![Message for a file from a newer HalfCube version](bilder/datei-fehler-neuere-version.png)

**When opening**

| Code | What happened? | What can you do? |
|---|---|---|
| HC-FILE-001 | The file could not be read. | Check that it still exists, that you may read it and that no other program locks it. |
| HC-FILE-002 | The file is larger than 256 MiB. | HalfCube opens files only up to this size. The message names the size of the file. |
| HC-FILE-003 | The file is not a HalfCube project file. | Check that it is the right file. |
| HC-FILE-004 | The file is damaged: cut off, altered, or the checksum does not match. | Restore it from a backup. |
| HC-FILE-005 | The file comes from a newer HalfCube version. | Update HalfCube. The message names the file format of the file, the highest readable format and, if known, the version that wrote it. |
| HC-FILE-006 | HalfCube refused the file because its structure or a size does not meet the rules. | Open only files from sources you trust. The message names the limit that was exceeded. |
| HC-FILE-016 | The calculation unit of HalfCube (the “engine”) did not read the file. | Wait a moment and open the file again. |

In each of these cases the file stays unchanged and is not opened.

**When saving**

| Code | What happened? | What can you do? |
|---|---|---|
| HC-FILE-010 | There is not enough space on the drive. | Free some space or choose **Save as…** on another drive. |
| HC-FILE-011 | You have no permission to write at this place, or it is read-only. | Choose **Save as…** for another place. |
| HC-FILE-012 | The file name or path is not valid or too long, or the folder no longer exists. | Choose **Save as…** with another name or place. |
| HC-FILE-013 | Another program is using the file, also after several tries. | Close the other program and save again. |
| HC-FILE-014 | The system refused to write for another reason. | Try again or choose another place. The message names the system code. |
| HC-FILE-015 | The engine could not pack the document. Nothing was written. | Try again. If that does not help, restart HalfCube and report the error with the copied text. |

**Notices in the background**

| Code | Meaning |
|---|---|
| HC-FILE-020 | The automatic backup failed (see section 3.7). |
| HC-FILE-021 | A backup could not be read, restored or deleted. It is kept where possible. |
| HC-FILE-030 | The lock file could not be created (see section 3.6). |
| HC-FILE-040 | A file command was not run because another change is still in progress, for example an open dimension field. Finish the input with Enter or Esc and try again. The document is unchanged. |

> [!NOTE]
> Next to a project file there can be a file whose name starts with `~` and ends with `.tmp`. It stays behind if HalfCube was ended abruptly while saving. Your actual file is not affected. You can delete the `.tmp` file.

## 3.9 What is stored where

- **Project files** lie where you save them, also on a network drive. HalfCube stores them nowhere else and sends them nowhere.
- The **lock file** lies next to the project file. It holds your user name, the name of your computer and the time of opening. It disappears when you close the file.
- The **automatic backups** lie in the HalfCube data folder on your computer and do not leave it.
- HalfCube does not send documents to the internet.

# 4 Licence and bundled components

HalfCube does not consist of its own code alone. It contains **components** from other projects, for example for the geometry. Each component has its own **licence**. A licence is the permission of the author to use a work under certain conditions. This chapter tells you which licence HalfCube is under, which components belong to it and where to find the full texts.

## 4.1 The licence of HalfCube

HalfCube is provided under the **PolyForm Shield License 1.0.0**. The licence permits free use, private and commercial, and changes for your own use. For example, you can sell parts you designed with HalfCube. Offering products that compete with HalfCube is excluded. There is no warranty.

The source code of HalfCube is public. Still, HalfCube does not call itself “open source”, because that term has a fixed meaning that this licence does not meet. The right word is “source-available”.

> [!NOTE]
> This is a plain summary, not legal advice. The licence text decides.

## 4.2 Where to find the texts

All licences are inside HalfCube itself. You do not need an internet connection for this.

1. Click the “i” in the title bar. The window “About HalfCube” opens on the tab **Info**.
2. The section **Licence** holds the summary. Click **Show licence text** to read the full text of the PolyForm Shield License.
3. Click **View NOTICE file** to read the file `NOTICE`. It contains the required notices, the additional permission for the bundled libraries (see section 4.3) and the note about the earlier versions under the GPL.
4. Click **Source code on GitHub** to open the public source code.

All components are on the tab **Licences**:

1. Open “About HalfCube” and switch to the tab **Licences**. You can also reach it with the link **Licences** below the sentence “Contains … under the LGPL-2.1” on the tab “Info”.
2. The list is sorted by area: **This program**, **Construction kernel**, **User interface** and **Program shell**. Type a name into the field **Search components** to find what you are looking for faster.
3. Click a component. You see its **licence**, the **copyright notice**, the **source** and below them the **licence text**.
4. Click **All components** to go back to the list.

The list shows only the components that are in the version you use.

## 4.3 The most important components

| Component | What HalfCube uses it for | Licence |
|---|---|---|
| Open CASCADE Technology (OCCT) | The geometry kernel. It calculates the bodies. | LGPL-2.1 with the Open CASCADE exception |
| planegcs | The sketch solver from FreeCAD. It keeps the dimensions and constraints of a sketch. | LGPL-2.1 |
| Eigen | Maths library for the sketch solver. | MPL-2.0 |
| React, three.js and others | Interface and 3D view. | mostly MIT |
| Geist and Geist Mono | The fonts of HalfCube. | SIL Open Font License 1.1 |
| Electron, Chromium, Velopack, Microsoft Visual C++ runtime | Frame of the Windows program. | various, see the tab “Licences” |

The full list with the exact licences is on the tab “Licences”.

### Notice about Open CASCADE Technology

HalfCube makes use of, and is based on facilities provided by, the **Open CASCADE Technology** software (OCCT, https://dev.opencascade.org). OCCT is licensed under the GNU Lesser General Public License, version 2.1 (LGPL-2.1), with the Open CASCADE exception (version 1.0). This exception requires the accompanying documentation to say so. This is that notice. The licence text of OCCT is on the tab “Licences”, under the component “Open CASCADE Technology (OCCT)”.

The LGPL allows you to change the bundled libraries and to use HalfCube with the changed version. The file `NOTICE` adds a permission for this: you may change HalfCube for your own use, and you may reverse engineer it as far as that is needed to debug such changes. You find the source code through **Source code on GitHub**.

## 4.4 Name and logo

The name “HalfCube” and the logo are not part of the licence of the code. How you may use them is described in the file `TRADEMARKS.md` in the public source code (see section 4.2, step 4).
