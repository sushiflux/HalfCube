using HalfCube.Setup.Localization;

namespace HalfCube.Setup;

/// <summary>Every text of the setup by its key. The words are in Localization/de.json and en.json and, for every other language, in translations/&lt;id&gt;/setup.json.</summary>
internal static class SetupTexts
{
    public static readonly Msg WindowTitle = new("install.windowTitle");
    public static readonly Msg SideInstall = new("install.sideInstall");
    public static readonly Msg SideUpdate = new("install.sideUpdate");

    public static readonly Msg StepWelcome = new("install.stepWelcome");
    public static readonly Msg StepLicence = new("install.stepLicence");
    public static readonly Msg StepLocation = new("install.stepLocation");
    public static readonly Msg StepInstall = new("install.stepInstall");
    public static readonly Msg StepDone = new("install.stepDone");

    public static readonly Msg Install = new("install.install");
    public static readonly Msg Update = new("install.update");
    public static readonly Msg StartNow = new("install.startNow");
    public static readonly Msg Uninstall = new("install.uninstall");

    // ---- welcome -------------------------------------------------------------------------------------------------------------
    public static readonly Msg WelcomeKicker = new("install.welcomeKicker");
    public static readonly Msg WelcomeTitle = new("install.welcomeTitle");
    public static readonly Msg WelcomeSubtitle = new("install.welcomeSubtitle");
    public static readonly Msg UpdateTitle = new("install.updateTitle");
    public static Msg UpdateSubtitle(string installed) => new("install.updateSubtitle", ("installed", installed));
    /// <summary>The line under a language's name on the welcome page. It is always read in that language, whatever the setup speaks.</summary>
    public static readonly Msg LanguageNote = new("install.languageNote");
    public static readonly Msg FeatureSketch = new("install.featureSketch");
    public static readonly Msg FeatureTimeline = new("install.featureTimeline");
    public static readonly Msg FeatureFree = new("install.featureFree");

    // ---- licence -------------------------------------------------------------------------------------------------------------
    public static readonly Msg LicenceKicker = new("install.licenceKicker");
    public static readonly Msg LicenceTitle = new("install.licenceTitle");
    public static readonly Msg LicenceSubtitle = new("install.licenceSubtitle");
    public static readonly Msg LicenceSource = new("install.licenceSource");
    public static readonly Msg LicenceAgree = new("install.licenceAgree");
    public static readonly Msg LicenceAgreeHint = new("install.licenceAgreeHint");
    // Heading of the second section in the licence box (the NOTICE file: Required Notice, LGPL permission, OCCT notice, history)
    public static readonly Msg NoticeHeading = new("install.noticeHeading");
    public static readonly Msg LicenceMissing = new("install.licenceMissing");
    public static readonly Msg LibOcct = new("install.libOcct");
    public static readonly Msg LibOcctLicence = new("install.libOcctLicence");
    public static readonly Msg LibPlanegcs = new("install.libPlanegcs");
    public static readonly Msg LibPlanegcsLicence = new("install.libPlanegcsLicence");
    public static readonly Msg LibEigen = new("install.libEigen");
    public static readonly Msg LibEigenLicence = new("install.libEigenLicence");

    // ---- location ------------------------------------------------------------------------------------------------------------
    public static readonly Msg LocationKicker = new("install.locationKicker");
    public static readonly Msg LocationTitle = new("install.locationTitle");
    public static readonly Msg LocationSubtitle = new("install.locationSubtitle");
    public static readonly Msg LocationUpdateSubtitle = new("install.locationUpdateSubtitle");
    public static readonly Msg ProgramFolder = new("install.programFolder");
    public static readonly Msg ChangeFolder = new("install.changeFolder");
    public static readonly Msg StartMenuTitle = new("install.startMenuTitle");
    public static readonly Msg DesktopTitle = new("install.desktopTitle");
    public static readonly Msg DataNote = new("install.dataNote");
    public static Msg FolderSpace(string needed, string free) => new("install.folderSpace", ("needed", needed), ("free", free));
    public static Msg FolderUnsafe(string path) => new("install.folderUnsafe", ("path", path));
    public static Msg FolderNotEmpty(string path) => new("install.folderNotEmpty", ("path", path));

    // ---- installing ----------------------------------------------------------------------------------------------------------
    public static readonly Msg InstallKicker = new("install.installKicker");
    public static readonly Msg InstallTitle = new("install.installTitle");
    public static readonly Msg UpdatingTitle = new("install.updatingTitle");
    public static readonly Msg InstallSubtitle = new("install.installSubtitle");
    public static readonly Msg FailedTitle = new("install.failedTitle");
    public static readonly Msg FailedSubtitle = new("install.failedSubtitle");
    public static readonly Msg MeasuredHint = new("install.measuredHint");

    // Each task has the wording while it runs and the wording once it is done
    public static readonly Msg TaskPrepare = new("install.taskPrepare");
    public static readonly Msg TaskPrepareDone = new("install.taskPrepareDone");
    public static readonly Msg TaskPackage = new("install.taskPackage");
    public static readonly Msg TaskPackageDone = new("install.taskPackageDone");
    public static readonly Msg TaskFiles = new("install.taskFiles");
    public static readonly Msg TaskFilesDone = new("install.taskFilesDone");
    public static readonly Msg TaskShortcuts = new("install.taskShortcuts");
    public static readonly Msg TaskShortcutsDone = new("install.taskShortcutsDone");
    public static readonly Msg TaskFinish = new("install.taskFinish");
    public static readonly Msg TaskFinishDone = new("install.taskFinishDone");

    public static Msg DetailRequirements(string windows, string free) => new("install.detailRequirements", ("windows", windows), ("free", free));
    public static Msg DetailSize(string size) => Msg.Literal(size);
    public static Msg DetailProgress(string done, string total) => new("install.detailProgress", ("done", done), ("total", total));

    public static readonly Msg CancelQuestion = new("install.cancelQuestion");
    public static readonly Msg CancelYes = new("install.cancelYes");
    public static readonly Msg CancelNo = new("install.cancelNo");

    // ---- errors (complete, with a code; the window shows them in a copyable box) ---------------------------------------------
    private static Msg Fail(string code, Msg headline, Msg details) => Msg.Literal($"{{headline}} ({code})\n\n{{details}}", ("headline", headline), ("details", details));

    public static Msg ErrElevated() => Fail("HC-SETUP-001",
        new("install.errElevatedHeadline"),
        new("install.errElevatedText"));

    public static Msg ErrFolderUnsafe(string path) => Fail("HC-SETUP-002",
        new("install.errFolderUnsafeHeadline"), FolderUnsafe(path));

    public static Msg ErrFolderNotEmpty(string path) => Fail("HC-SETUP-003",
        new("install.errFolderNotEmptyHeadline"), FolderNotEmpty(path));

    public static Msg ErrNoSpace(string folder, string needed, string free) => Fail("HC-SETUP-004",
        new("install.errNoSpaceHeadline"),
        new("install.errNoSpaceText", ("folder", folder), ("needed", needed), ("free", free)));

    public static Msg ErrPayloadBroken(string what) => Fail("HC-SETUP-005",
        new("install.errPayloadBrokenHeadline"),
        new("install.errPayloadBrokenText", ("what", what)));

    public static Msg ErrExtractFailed(string folder, string reason) => Fail("HC-SETUP-006",
        new("install.errExtractFailedHeadline"),
        new("install.errExtractFailedText", ("folder", folder), ("reason", reason)));

    public static Msg ErrVelopackFailed(int exitCode, string logFile, string logTail) => Fail("HC-SETUP-007",
        new("install.errVelopackFailedHeadline"),
        new("install.errVelopackFailedText", ("exitCode", exitCode), ("logFile", logFile), ("logTail", logTail)));

    public static Msg ErrVelopackTimeout(int minutes) => Fail("HC-SETUP-008",
        new("install.errVelopackTimeoutHeadline"),
        new("install.errVelopackTimeoutText", ("minutes", minutes)));

    public static Msg ErrMainExeMissing(string path) => Fail("HC-SETUP-009",
        new("install.errMainExeMissingHeadline"),
        new("install.errMainExeMissingText", ("path", path)));

    // The setup itself succeeded; only the optional start of the installed program after it failed.
    public static Msg ErrLaunchFailed(string reason) => Fail("HC-SETUP-011",
        new("install.errLaunchFailedHeadline"),
        new("install.errLaunchFailedText", ("reason", reason)));

    public static Msg ErrStartFailed(string reason) => Fail("HC-SETUP-010",
        new("install.errStartFailedHeadline"),
        new("install.errStartFailedText", ("reason", reason)));

    // ---- done ----------------------------------------------------------------------------------------------------------------
    public static readonly Msg DoneKicker = new("install.doneKicker");
    public static readonly Msg DoneTitle = new("install.doneTitle");
    public static readonly Msg DoneUpdatedTitle = new("install.doneUpdatedTitle");
    public static readonly Msg DoneSubtitle = new("install.doneSubtitle");
    public static readonly Msg TipSketchTitle = new("install.tipSketchTitle");
    public static readonly Msg TipSketchText = new("install.tipSketchText");
    public static readonly Msg TipExtrudeTitle = new("install.tipExtrudeTitle");
    public static readonly Msg TipExtrudeText = new("install.tipExtrudeText");
    public static readonly Msg TipViewsTitle = new("install.tipViewsTitle");
    public static readonly Msg TipViewsText = new("install.tipViewsText");
}

/// <summary>The texts of the uninstall window.</summary>
internal static class UninstallTexts
{
    public static readonly Msg WindowTitle = new("uninstall.windowTitle");
    public static readonly Msg Side = new("uninstall.side");

    public static readonly Msg StepConfirm = new("uninstall.stepConfirm");
    public static readonly Msg StepRemove = new("uninstall.stepRemove");
    public static readonly Msg StepDone = new("uninstall.stepDone");

    public static readonly Msg ConfirmKicker = new("uninstall.confirmKicker");
    public static readonly Msg ConfirmTitle = new("uninstall.confirmTitle");
    public static readonly Msg ConfirmSubtitle = new("uninstall.confirmSubtitle");
    public static readonly Msg RemovedTitle = new("uninstall.removedTitle");
    /// <summary>What the "Removed" card adds when there are calculated films (count and size).</summary>
    public static Msg Films(int count, string size) => count == 1
        ? new("uninstall.filmsOne", ("size", size))
        : new("uninstall.films", ("count", count), ("size", size));
    public static Msg RemovedText(string size, bool withSettings = false) => withSettings
        ? new("uninstall.removedTextWithSettings", ("size", size))
        : new("uninstall.removedText", ("size", size));
    public static readonly Msg KeptTitle = new("uninstall.keptTitle");
    public static Msg KeptText(bool settingsRemoved = false) => settingsRemoved
        ? new("uninstall.keptTextWithoutSettings")
        : new("uninstall.keptText");
    // The box on the confirm page: unticked by default, so the settings stay unless the user asks
    public static readonly Msg RemoveSettingsLabel = new("uninstall.removeSettingsLabel");
    public static readonly Msg RemoveSettingsHint = new("uninstall.removeSettingsHint");
    public static readonly Msg ButtonUninstall = new("uninstall.buttonUninstall");

    public static readonly Msg RemoveKicker = new("uninstall.removeKicker");
    public static readonly Msg RemoveTitle = new("uninstall.removeTitle");
    public static Msg RemoveSubtitle(bool settingsRemoved = false) => settingsRemoved
        ? new("uninstall.removeSubtitleWithoutSettings")
        : new("uninstall.removeSubtitle");
    public static readonly Msg TaskStop = new("uninstall.taskStop");
    public static readonly Msg TaskStopDone = new("uninstall.taskStopDone");
    public static readonly Msg TaskFiles = new("uninstall.taskFiles");
    public static readonly Msg TaskFilesDone = new("uninstall.taskFilesDone");
    public static readonly Msg TaskShortcuts = new("uninstall.taskShortcuts");
    public static readonly Msg TaskShortcutsDone = new("uninstall.taskShortcutsDone");

    public static readonly Msg DoneKicker = new("uninstall.doneKicker");
    public static readonly Msg DoneTitle = new("uninstall.doneTitle");
    public static readonly Msg DoneSubtitle = new("uninstall.doneSubtitle");
    public static readonly Msg StillThereTitle = new("uninstall.stillThereTitle");
    public static readonly Msg StillThereText = new("uninstall.stillThereText");
    /// <summary>"Still there" after the settings were removed: the projects, and the unsaved work if autosave entries were found.</summary>
    public static Msg StillThereAfterSettings(bool recoveryKept) => recoveryKept
        ? new("uninstall.stillThereAfterSettingsWithRecovery")
        : new("uninstall.stillThereAfterSettings");
    public static readonly Msg SettingsRemovedTitle = new("uninstall.settingsRemovedTitle");
    public static Msg SettingsRemovedText(int count) => count > 0
        ? new("uninstall.settingsRemovedText")
        : new("uninstall.settingsRemovedTextNone");
    public static readonly Msg SettingsNotRemovedTitle = new("uninstall.settingsNotRemovedTitle");
    /// <summary>The names that could not be deleted (at most two are listed); the uninstall itself succeeded.</summary>
    public static Msg SettingsNotRemovedText(IReadOnlyList<string> names)
    {
        var list = string.Join(", ", names.Take(2));
        return names.Count > 2
            ? new("uninstall.settingsNotRemovedTextMore", ("list", list), ("count", names.Count - 2))
            : new("uninstall.settingsNotRemovedText", ("list", list));
    }
    public static readonly Msg FilmsNotRemovedTitle = new("uninstall.filmsNotRemovedTitle");
    public static readonly Msg FilmsNotRemovedText = new("uninstall.filmsNotRemovedText");
    public static readonly Msg FailedTitle = new("uninstall.failedTitle");
    public static readonly Msg FailedSubtitle = new("uninstall.failedSubtitle");

    private static Msg Fail(string code, Msg headline, Msg details) => Msg.Literal($"{{headline}} ({code})\n\n{{details}}", ("headline", headline), ("details", details));

    public static Msg ErrNotFound() => Fail("HC-UNINST-001",
        new("uninstall.errNotFoundHeadline"),
        new("uninstall.errNotFoundText"));

    public static Msg ErrStartFailed(string reason) => Fail("HC-UNINST-002",
        new("uninstall.errStartFailedHeadline"),
        Msg.Literal(reason));

    public static Msg ErrFailed(int exitCode, string folder, string logFile, string logTail) => Fail("HC-UNINST-003",
        new("uninstall.errFailedHeadline"),
        new("uninstall.errFailedText", ("exitCode", exitCode), ("folder", folder), ("logFile", logFile), ("logTail", logTail)));

    public static Msg ErrLeftover(string folder) => Fail("HC-UNINST-004",
        new("uninstall.errLeftoverHeadline"),
        new("uninstall.errLeftoverText", ("folder", folder)));
}
