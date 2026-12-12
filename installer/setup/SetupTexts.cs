using HalfCube.Setup.Localization;

namespace HalfCube.Setup;

/// <summary>Every text of the setup and the uninstaller, German and English side by side.</summary>
internal static class SetupTexts
{
    public static readonly Msg WindowTitle = new($"{ProductInfo.Name} installieren", $"Install {ProductInfo.Name}");
    public static readonly Msg SideInstall = new("Installation", "Setup");
    public static readonly Msg SideUpdate = new("Aktualisierung", "Update");

    public static readonly Msg StepWelcome = new("Willkommen", "Welcome");
    public static readonly Msg StepLicence = new("Lizenz", "Licence");
    public static readonly Msg StepLocation = new("Ort", "Location");
    public static readonly Msg StepInstall = new("Installieren", "Installing");
    public static readonly Msg StepDone = new("Fertig", "Done");

    public static readonly Msg Install = new("Installieren", "Install");
    public static readonly Msg Update = new("Aktualisieren", "Update");
    public static readonly Msg StartNow = new($"{ProductInfo.Name} starten", $"Start {ProductInfo.Name}");
    public static readonly Msg Uninstall = new("Deinstallieren", "Uninstall");

    // ---- welcome -------------------------------------------------------------------------------------------------------------
    public static readonly Msg WelcomeKicker = new("Willkommen", "Welcome");
    public static readonly Msg WelcomeTitle = new($"Willkommen bei {ProductInfo.Name}", $"Welcome to {ProductInfo.Name}");
    public static readonly Msg WelcomeSubtitle = new(
        "Parametrisches CAD für Windows: erst skizzieren, dann Körper bauen. Wähle deine Sprache.",
        "Parametric CAD for Windows: sketch first, then build solid bodies. Choose your language.");
    public static readonly Msg UpdateTitle = new($"{ProductInfo.Name} aktualisieren", $"Update {ProductInfo.Name}");
    public static Msg UpdateSubtitle(string installed) => new(
        $"{ProductInfo.Name} {installed} ist schon installiert und wird ersetzt. Deine Projekte und Einstellungen bleiben erhalten. Wähle deine Sprache.",
        $"{ProductInfo.Name} {installed} is already installed and will be replaced. Your projects and settings are kept. Choose your language.");
    public static readonly Msg GermanText = new("Programm und Handbuch auf Deutsch.", "Programm und Handbuch auf Deutsch.");
    public static readonly Msg EnglishText = new("Program and manual in English.", "Program and manual in English.");
    public static readonly Msg FeatureSketch = new("Skizzen mit Abhängigkeiten und Maßen", "Sketches with constraints and dimensions");
    public static readonly Msg FeatureTimeline = new("Zeitleiste: jeder Schritt bleibt änderbar", "Timeline: every step stays editable");
    public static readonly Msg FeatureFree = new("Kostenlos nutzbar, quelloffen, ohne Konto", "Free to use, source-available, no account");

    // ---- licence -------------------------------------------------------------------------------------------------------------
    public static readonly Msg LicenceKicker = new("Lizenz", "Licence");
    public static readonly Msg LicenceTitle = new("Quelloffene Software", "Source-available software");
    public static readonly Msg LicenceSubtitle = new(
        $"{ProductInfo.Name} wird unter der PolyForm Shield License 1.0.0 bereitgestellt. Sie erlaubt die kostenlose Nutzung, privat und geschäftlich, sowie Änderungen für den eigenen Gebrauch. Ausgenommen ist das Anbieten von Produkten, die mit {ProductInfo.Name} im Wettbewerb stehen. Ohne Gewährleistung.",
        $"{ProductInfo.Name} is provided under the PolyForm Shield License 1.0.0. It permits free use, private and commercial, and changes for your own use. Offering products that compete with {ProductInfo.Name} is excluded. No warranty.");
    public static readonly Msg LicenceSource = new(
        "Quellcode: github.com/sushiflux/HalfCube · der Lizenztext ist das englische Original des PolyForm Project (polyformproject.org).",
        "Source code: github.com/sushiflux/HalfCube · the licence text is the original published by the PolyForm Project (polyformproject.org).");
    public static readonly Msg LicenceAgree = new("Ich stimme den Lizenzbedingungen zu", "I agree to the licence terms");
    public static readonly Msg LicenceAgreeHint = new("Bitte stimme den Lizenzbedingungen zu, um fortzufahren.", "Please agree to the licence terms to continue.");
    // Heading of the second section in the licence box (the NOTICE file: Required Notice, LGPL permission, OCCT notice, history)
    public static readonly Msg NoticeHeading = new("Hinweise (Datei NOTICE, englisches Original)", "Notices (file NOTICE)");
    public static readonly Msg LicenceMissing = new(
        "Der Lizenztext fehlt im Installationspaket (HC-SETUP-005). Bitte die Installationsdatei erneut herunterladen.",
        "The licence text is missing from the setup package (HC-SETUP-005). Please download the setup file again.");
    public static readonly Msg LibOcct = new("Open CASCADE", "Open CASCADE");
    public static readonly Msg LibOcctLicence = new("LGPL-2.1 mit Ausnahme", "LGPL-2.1 with exception");
    public static readonly Msg LibPlanegcs = new("planegcs", "planegcs");
    public static readonly Msg LibPlanegcsLicence = new("LGPL", "LGPL");
    public static readonly Msg LibEigen = new("Eigen", "Eigen");
    public static readonly Msg LibEigenLicence = new("MPL-2.0", "MPL-2.0");

    // ---- location ------------------------------------------------------------------------------------------------------------
    public static readonly Msg LocationKicker = new("Ort", "Location");
    public static readonly Msg LocationTitle = new($"Wohin kommt {ProductInfo.Name}?", $"Where does {ProductInfo.Name} go?");
    public static readonly Msg LocationSubtitle = new(
        "Nur für dich installiert – ohne Administratorrechte.",
        "Installed just for you – no administrator rights.");
    public static readonly Msg LocationUpdateSubtitle = new(
        "Der bisherige Programmordner wird durch die neue Version ersetzt.",
        "The previous program folder is replaced by the new version.");
    public static readonly Msg ProgramFolder = new("Programmordner", "Program folder");
    public static readonly Msg ChangeFolder = new("Ändern …", "Change …");
    public static readonly Msg StartMenuTitle = new("Eintrag im Startmenü", "Start menu entry");
    public static readonly Msg DesktopTitle = new("Verknüpfung auf dem Desktop", "Desktop shortcut");
    public static readonly Msg DataNote = new(
        "Deine Projekte (.hcube) und deine Einstellungen bleiben bei Updates und beim Deinstallieren erhalten.",
        "Your projects (.hcube) and your settings stay on updates and uninstall.");
    public static Msg FolderSpace(string needed, string free) => new(
        $"Benötigt etwa {needed}, frei sind {free}",
        $"Needs about {needed}, {free} free");
    public static Msg FolderUnsafe(string path) => new(
        $"„{path}“ kann nicht der Programmordner sein (Laufwerk, Benutzer- oder Systemordner). Bitte einen eigenen Unterordner wählen, z. B. …\\{ProductInfo.Name}.",
        $"“{path}” cannot be the program folder (a drive, user or system folder). Please choose a folder of its own, e.g. …\\{ProductInfo.Name}.");
    public static Msg FolderNotEmpty(string path) => new(
        $"Im Ordner „{path}“ liegen schon andere Dateien. Bitte einen leeren Ordner oder einen neuen Unterordner wählen.",
        $"The folder “{path}” already contains other files. Please choose an empty folder or a new subfolder.");

    // ---- installing ----------------------------------------------------------------------------------------------------------
    public static readonly Msg InstallKicker = new("Installation", "Installing");
    public static readonly Msg InstallTitle = new($"{ProductInfo.Name} wird installiert", $"Installing {ProductInfo.Name}");
    public static readonly Msg UpdatingTitle = new($"{ProductInfo.Name} wird aktualisiert", $"Updating {ProductInfo.Name}");
    public static readonly Msg InstallSubtitle = new("Das dauert meist weniger als eine Minute.", "This usually takes less than a minute.");
    public static readonly Msg FailedTitle = new("Installation unterbrochen", "Setup interrupted");
    public static readonly Msg FailedSubtitle = new("Der Grund steht unten vollständig.", "The full reason is shown below.");
    public static readonly Msg MeasuredHint = new("Fortschritt gemessen am Zielordner", "Progress measured on the target folder");

    // Each task has the wording while it runs and the wording once it is done
    public static readonly Msg TaskPrepare = new("Voraussetzungen werden geprüft", "Checking requirements");
    public static readonly Msg TaskPrepareDone = new("Voraussetzungen geprüft", "Requirements checked");
    public static readonly Msg TaskPackage = new("Paket wird vorbereitet", "Preparing the package");
    public static readonly Msg TaskPackageDone = new("Paket vorbereitet", "Package prepared");
    public static readonly Msg TaskFiles = new("Programmdateien werden entpackt", "Extracting program files");
    public static readonly Msg TaskFilesDone = new("Programmdateien entpackt", "Program files extracted");
    public static readonly Msg TaskShortcuts = new("Verknüpfungen werden angelegt", "Creating shortcuts");
    public static readonly Msg TaskShortcutsDone = new("Verknüpfungen angelegt", "Shortcuts created");
    public static readonly Msg TaskFinish = new("Abschließen", "Finishing");
    public static readonly Msg TaskFinishDone = new("Abgeschlossen", "Finished");

    public static Msg DetailRequirements(string windows, string free) => new($"{windows} · {free} frei", $"{windows} · {free} free");
    public static Msg DetailSize(string size) => new(size, size);
    public static Msg DetailProgress(string done, string total) => new($"{done} von {total}", $"{done} of {total}");

    public static readonly Msg CancelQuestion = new(
        "Installation abbrechen? Es wurde noch nichts installiert.",
        "Cancel setup? Nothing has been installed yet.");
    public static readonly Msg CancelYes = new("Installation abbrechen", "Cancel setup");
    public static readonly Msg CancelNo = new("Weiter installieren", "Continue setup");

    // ---- errors (complete, with a code; the window shows them in a copyable box) ---------------------------------------------
    private static Msg Fail(string code, Msg headline, Msg details) => new(
        $"{headline.De} ({code})\n\n{details.De}",
        $"{headline.En} ({code})\n\n{details.En}");

    public static Msg ErrElevated() => Fail("HC-SETUP-001",
        new("Das Setup läuft mit Administratorrechten", "Setup is running with administrator rights"),
        new($"{ProductInfo.Name} wird nur für dich installiert. Als Administrator landeten Programm und Einstellungen womöglich im Konto des Administrators statt in deinem. Bitte die Installationsdatei normal per Doppelklick starten (nicht „Als Administrator ausführen“).",
            $"{ProductInfo.Name} is installed just for you. As administrator, program and settings could end up in the administrator's account instead of yours. Please start the setup file normally with a double-click (not “Run as administrator”)."));

    public static Msg ErrFolderUnsafe(string path) => Fail("HC-SETUP-002",
        new("Dieser Ordner kann nicht der Programmordner sein", "This folder cannot be the program folder"), FolderUnsafe(path));

    public static Msg ErrFolderNotEmpty(string path) => Fail("HC-SETUP-003",
        new("Der Zielordner ist nicht leer", "The target folder is not empty"), FolderNotEmpty(path));

    public static Msg ErrNoSpace(string folder, string needed, string free) => Fail("HC-SETUP-004",
        new("Nicht genug Platz auf dem Laufwerk", "Not enough space on the drive"),
        new($"Für „{folder}“ werden etwa {needed} gebraucht, frei sind {free}. Schaffe Platz oder wähle einen anderen Ordner.",
            $"“{folder}” needs about {needed}, {free} free. Free some space or choose another folder."));

    public static Msg ErrPayloadBroken(string what) => Fail("HC-SETUP-005",
        new("Die Installationsdatei ist beschädigt", "The setup file is damaged"),
        new($"Die Datei ist unvollständig heruntergeladen oder verändert worden ({what}). Bitte erneut herunterladen.",
            $"The file was not downloaded completely or was changed ({what}). Please download it again."));

    public static Msg ErrExtractFailed(string folder, string reason) => Fail("HC-SETUP-006",
        new("Das Installationspaket ließ sich nicht entpacken", "The installation package could not be extracted"),
        new($"Der Zwischenordner „{folder}“ ließ sich nicht beschreiben: {reason} Ein Virenschutz kann die Datei gerade prüfen: kurz warten und erneut versuchen.",
            $"The temporary folder “{folder}” could not be written: {reason} A virus scanner may be checking the file: wait a moment and try again."));

    public static Msg ErrVelopackFailed(int exitCode, string logFile, string logTail) => Fail("HC-SETUP-007",
        new("Programmdateien konnten nicht installiert werden", "The program files could not be installed"),
        new($"Das Installationsprogramm (Velopack) endete mit Code {exitCode}. Häufige Ursache: Ein anderes Programm hält Dateien im Zielordner fest, zum Beispiel ein Virenschutz. Warte einen Moment und versuche es erneut. Deine Projekte sind nicht betroffen.\n\nProtokoll ({logFile}):\n{logTail}",
            $"The installer (Velopack) ended with code {exitCode}. Common cause: another program holds files in the target folder, for example a virus scanner. Wait a moment and try again. Your projects are not affected.\n\nLog ({logFile}):\n{logTail}"));

    public static Msg ErrVelopackTimeout(int minutes) => Fail("HC-SETUP-008",
        new("Die Installation brauchte zu lange", "The installation took too long"),
        new($"Das Installationsprogramm war nach {minutes} Minuten nicht fertig und wurde beendet. Der Zielordner kann unvollständig sein; ein neuer Versuch ersetzt ihn.",
            $"The installer was not finished after {minutes} minutes and was stopped. The target folder may be incomplete; a new attempt replaces it."));

    public static Msg ErrMainExeMissing(string path) => Fail("HC-SETUP-009",
        new("Das Programm fehlt nach der Installation", "The program is missing after installation"),
        new($"Die Datei „{path}“ wurde nicht angelegt. Ein Virenschutz kann sie entfernt haben. Prüfe dessen Meldungen und versuche es erneut.",
            $"The file “{path}” was not created. A virus scanner may have removed it. Check its messages and try again."));

    // The setup itself succeeded; only the optional start of the installed program after it failed.
    public static Msg ErrLaunchFailed(string reason) => Fail("HC-SETUP-011",
        new($"{ProductInfo.Name} ließ sich nicht starten", $"{ProductInfo.Name} could not be started"),
        new($"{reason} {ProductInfo.Name} ist installiert und bleibt unverändert. Starte es über das Startmenü.",
            $"{reason} {ProductInfo.Name} is installed and stays unchanged. Start it from the Start menu."));

    public static Msg ErrStartFailed(string reason) => Fail("HC-SETUP-010",
        new("Das Installationsprogramm ließ sich nicht starten", "The installer could not be started"),
        new($"{reason} Ein Virenschutz kann den Start verhindern. Bitte erneut versuchen.",
            $"{reason} A virus scanner may be blocking it. Please try again."));

    // ---- done ----------------------------------------------------------------------------------------------------------------
    public static readonly Msg DoneKicker = new("Geschafft", "All set");
    public static readonly Msg DoneTitle = new($"{ProductInfo.Name} ist bereit", $"{ProductInfo.Name} is ready");
    public static readonly Msg DoneUpdatedTitle = new($"{ProductInfo.Name} ist aktuell", $"{ProductInfo.Name} is up to date");
    public static readonly Msg DoneSubtitle = new(
        $"Drei Hinweise für den Anfang mit {ProductInfo.Name}.",
        $"Three hints to get you started with {ProductInfo.Name}.");
    public static readonly Msg TipSketchTitle = new("Erst skizzieren, dann bemaßen", "Sketch first, then dimension");
    public static readonly Msg TipSketchText = new("Zeichne eine Skizze und tippe die Maße direkt ein.", "Draw a sketch and type the dimensions right away.");
    public static readonly Msg TipExtrudeTitle = new("Mit E extrudieren", "Extrude with E");
    public static readonly Msg TipExtrudeText = new("E zieht eine Skizzenfläche oder Körperfläche in die Höhe.", "E pulls a sketch area or a body face up into height.");
    public static readonly Msg TipViewsTitle = new("Ansichten auf Zifferntasten", "Views on the digit keys");
    public static readonly Msg TipViewsText = new("Strg + Ziffer speichert die Kamera, die Ziffer springt zurück.", "Ctrl + digit saves the camera, the digit jumps back.");
}

/// <summary>The texts of the uninstall window.</summary>
internal static class UninstallTexts
{
    public static readonly Msg WindowTitle = new($"{ProductInfo.Name} deinstallieren", $"Uninstall {ProductInfo.Name}");
    public static readonly Msg Side = new("Deinstallation", "Uninstall");

    public static readonly Msg StepConfirm = new("Bestätigen", "Confirm");
    public static readonly Msg StepRemove = new("Entfernen", "Removing");
    public static readonly Msg StepDone = new("Fertig", "Done");

    public static readonly Msg ConfirmKicker = new("Deinstallation", "Uninstall");
    public static readonly Msg ConfirmTitle = new($"{ProductInfo.Name} deinstallieren?", $"Uninstall {ProductInfo.Name}?");
    public static readonly Msg ConfirmSubtitle = new(
        $"Das Programm wird von diesem PC entfernt. Das lässt sich nicht rückgängig machen, du kannst {ProductInfo.Name} aber jederzeit neu installieren.",
        $"The program is removed from this PC. This cannot be undone, but you can reinstall {ProductInfo.Name} at any time.");
    public static readonly Msg RemovedTitle = new("Wird entfernt", "Removed");
    public static Msg RemovedText(string size, bool withSettings = false) => withSettings
        ? new($"Das Programm ({size}), der Eintrag im Startmenü, die Verknüpfung auf dem Desktop und deine Einstellungen",
            $"The program ({size}), the start menu entry, the desktop shortcut and your settings")
        : new($"Das Programm ({size}), der Eintrag im Startmenü und die Verknüpfung auf dem Desktop",
            $"The program ({size}), the start menu entry and the desktop shortcut");
    public static readonly Msg KeptTitle = new("Bleibt erhalten", "Kept");
    public static Msg KeptText(bool settingsRemoved = false) => settingsRemoved
        ? new("Deine Projekte (.hcube) und nicht gespeicherte Arbeit aus einem Absturz.",
            "Your projects (.hcube) and unsaved work left by a crash.")
        : new("Deine Projekte (.hcube) und deine Einstellungen.",
            "Your projects (.hcube) and your settings.");
    // The box on the confirm page: unticked by default, so the settings stay unless the user asks
    public static readonly Msg RemoveSettingsLabel = new("Einstellungen auch entfernen", "Also remove settings");
    public static readonly Msg RemoveSettingsHint = new(
        "Löscht die Programm-Einstellungen und die Wahl aus dem Setup (Sprache, Hell oder Dunkel). Deine Projekte (.hcube) und nicht gespeicherte Arbeit aus einem Absturz bleiben erhalten.",
        "Deletes the program settings and the choices made in the setup (language, light or dark). Your projects (.hcube) and unsaved work left by a crash are kept.");
    public static readonly Msg ButtonUninstall = new("Deinstallieren", "Uninstall");

    public static readonly Msg RemoveKicker = new("Deinstallation", "Uninstall");
    public static readonly Msg RemoveTitle = new($"{ProductInfo.Name} wird entfernt", $"Removing {ProductInfo.Name}");
    public static Msg RemoveSubtitle(bool settingsRemoved = false) => settingsRemoved
        ? new("Deine Projekte bleiben erhalten.", "Your projects are kept.")
        : new("Deine Projekte und Einstellungen bleiben erhalten.", "Your projects and settings are kept.");
    public static readonly Msg TaskStop = new($"{ProductInfo.Name} wird beendet", $"Closing {ProductInfo.Name}");
    public static readonly Msg TaskStopDone = new($"{ProductInfo.Name} beendet", $"{ProductInfo.Name} closed");
    public static readonly Msg TaskFiles = new("Programmdateien werden entfernt", "Removing program files");
    public static readonly Msg TaskFilesDone = new("Programmdateien entfernt", "Program files removed");
    public static readonly Msg TaskShortcuts = new("Verknüpfungen werden entfernt", "Removing shortcuts");
    public static readonly Msg TaskShortcutsDone = new("Verknüpfungen entfernt", "Shortcuts removed");

    public static readonly Msg DoneKicker = new("Fertig", "Done");
    public static readonly Msg DoneTitle = new($"{ProductInfo.Name} wurde entfernt", $"{ProductInfo.Name} was removed");
    public static readonly Msg DoneSubtitle = new($"Danke, dass du {ProductInfo.Name} ausprobiert hast.", $"Thank you for trying {ProductInfo.Name}.");
    public static readonly Msg StillThereTitle = new("Noch da", "Still there");
    public static readonly Msg StillThereText = new(
        $"Deine Projekte (.hcube) und deine Einstellungen. Nach einer neuen Installation sind die Einstellungen wieder da.",
        $"Your projects (.hcube) and your settings. After a new installation, your settings are back.");
    /// <summary>"Still there" after the settings were removed: the projects, and the unsaved work if autosave entries were found.</summary>
    public static Msg StillThereAfterSettings(bool recoveryKept) => recoveryKept
        ? new("Deine Projekte (.hcube). Nicht gespeicherte Arbeit aus einem Absturz bleibt liegen und wird dir bei einer neuen Installation angeboten.",
            "Your projects (.hcube). Unsaved work left by a crash stays and is offered to you again after a new installation.")
        : new("Deine Projekte (.hcube).", "Your projects (.hcube).");
    public static readonly Msg SettingsRemovedTitle = new("Einstellungen entfernt", "Settings removed");
    public static Msg SettingsRemovedText(int count) => count > 0
        ? new($"Deine Programm-Einstellungen und die Wahl aus dem Setup wurden gelöscht. Eine neue Installation startet mit den Standardwerten.",
            "Your program settings and the choices made in the setup were deleted. A new installation starts with the defaults.")
        : new("Es waren keine Einstellungen mehr vorhanden, die sich löschen ließen.", "There were no settings left to delete.");
    public static readonly Msg SettingsNotRemovedTitle = new("Einstellungen nicht ganz entfernt", "Settings not removed completely");
    /// <summary>The names that could not be deleted (at most two are listed); the uninstall itself succeeded.</summary>
    public static Msg SettingsNotRemovedText(IReadOnlyList<string> names)
    {
        var shown = names.Take(2).ToList();
        var more = names.Count - shown.Count;
        var list = string.Join(", ", shown);
        return new(
            $"Nicht gelöscht: {list}{(more > 0 ? $" und {more} weitere" : string.Empty)}. Lösche sie von Hand im Ordner %APPDATA%\\{ProductInfo.Name}.",
            $"Not deleted: {list}{(more > 0 ? $" and {more} more" : string.Empty)}. Delete them by hand in the folder %APPDATA%\\{ProductInfo.Name}.");
    }
    public static readonly Msg FailedTitle = new("Deinstallation unterbrochen", "Uninstall interrupted");
    public static readonly Msg FailedSubtitle = new("Der Grund steht unten vollständig.", "The full reason is shown below.");

    private static Msg Fail(string code, Msg headline, Msg details) => new(
        $"{headline.De} ({code})\n\n{details.De}",
        $"{headline.En} ({code})\n\n{details.En}");

    public static Msg ErrNotFound() => Fail("HC-UNINST-001",
        new($"{ProductInfo.Name} ist nicht installiert", $"{ProductInfo.Name} is not installed"),
        new("Es wurde keine Installation gefunden, die sich entfernen ließe.", "No installation was found that could be removed."));

    public static Msg ErrStartFailed(string reason) => Fail("HC-UNINST-002",
        new("Das Deinstallationsprogramm ließ sich nicht starten", "The uninstaller could not be started"),
        new(reason, reason));

    public static Msg ErrFailed(int exitCode, string folder, string logFile, string logTail) => Fail("HC-UNINST-003",
        new($"{ProductInfo.Name} konnte nicht vollständig entfernt werden", $"{ProductInfo.Name} could not be removed completely"),
        new($"Das Deinstallationsprogramm (Velopack) endete mit Code {exitCode}. Der Programmordner „{folder}“ kann teilweise noch vorhanden sein. Beende {ProductInfo.Name} und versuche es erneut. Deine Projekte sind nicht betroffen.\n\nProtokoll ({logFile}):\n{logTail}",
            $"The uninstaller (Velopack) ended with code {exitCode}. The program folder “{folder}” may still be partly there. Close {ProductInfo.Name} and try again. Your projects are not affected.\n\nLog ({logFile}):\n{logTail}"));

    public static Msg ErrLeftover(string folder) => Fail("HC-UNINST-004",
        new("Der Programmordner ist noch vorhanden", "The program folder is still there"),
        new($"Der Ordner „{folder}“ wurde nach der Deinstallation nicht entfernt, vermutlich hält ihn ein anderes Programm fest. Er lässt sich nach einem Neustart von Hand löschen. Deine Projekte sind nicht betroffen.",
            $"The folder “{folder}” was not removed after uninstalling, probably because another program holds it. It can be deleted by hand after a restart. Your projects are not affected."));
}
