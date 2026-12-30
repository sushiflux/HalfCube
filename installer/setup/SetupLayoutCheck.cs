using System.Text;
using HalfCube.Setup.Localization;
using HalfCube.Setup.Ui;

namespace HalfCube.Setup;

/// <summary>
/// <c>--test-layout &lt;folder&gt;</c>: renders every page of the setup - new installation and update - and of the uninstaller in every
/// language it has texts of, light and dark, at 100, 150 and 200 % into PNG files (never shown, nothing installed) and checks that every owner-drawn text
/// fits its fixed box, every control lies inside its parent and the frame (primary button, content area, close button) never moves
/// between states.
/// </summary>
internal static partial class SetupLayoutCheck
{
    public static int Run(SetupState template, string folder)
    {
        Directory.CreateDirectory(folder);
        var report = new StringBuilder();
        var failures = 0;
        var pictures = 0;
        report.AppendLine($"Fonts: {(Fonts.HasGeist ? "Geist" : "system fallback (Geist could not be registered: " + (Fonts.FailureReason ?? "families not found in the font collection") + ")")}");
        if (!Fonts.HasGeist) failures++;

        failures += CheckAgreementBox(template, report);
        failures += CheckSettingsCleanup(report);
        failures += CheckSessionCleanup(report);
        failures += CheckLinkedFilesCleanup(report);
        failures += CheckFilmsCleanup(report);
        failures += CheckFilmsOwnership(report);
        failures += CheckFilmsInWindow(template, report);
        failures += CheckFolderGoneWait(report);
        failures += CheckRemoveSettingsBox(template, report);
        failures += CheckLicenceText(template, folder, report);
        failures += CheckLanguageList(template, folder, report, ref pictures);

        foreach (var update in new[] { false, true })
        foreach (var language in TextFiles.Known.Select(l => l.Id).Where(id => TextFiles.KeysOf(id).Count > 0))
        foreach (var dark in new[] { false, true })
        foreach (var scale in new[] { 1f, 1.5f, 2f })
        {
            UiLang.SetForCheck(language);
            ThemeMode.Set(dark);
            var tag = $"{(update ? "update" : "install")}-{language}-{(dark ? "dark" : "light")}-{scale * 100:0}";
            var state = new SetupState
            {
                Info = template.Info,
                InstalledVersion = update ? "2026.11.4" : null,
                LicenceText = template.LicenceText,
                NoticeText = template.NoticeText,
                InstallDir = $@"C:\Users\Name\AppData\Local\{ProductInfo.Name}",
            };
            using (var window = new SetupWindow(state, (_, _) => Task.CompletedTask, scale))
            {
                var results = Capture(window, window.TestStates(), folder, tag);
                pictures += results.Pictures;
                failures += results.Failures;
                report.Append(results.Report);
            }
            if (update) continue;
            var uninstall = new UninstallState { DisplayVersion = template.Info.DisplayVersion, SizeText = "480 MB" };
            using (var window = new UninstallWindow(uninstall, (_, _) => Task.FromResult<SettingsRemoval?>(null), scale))
            {
                var results = Capture(window, window.TestStates(), folder, $"uninstall-{language}-{(dark ? "dark" : "light")}-{scale * 100:0}");
                pictures += results.Pictures;
                failures += results.Failures;
                report.Append(results.Report);
            }
        }

        var summary = $"Layout check (installer): {pictures} pictures, {failures} failure(s). Folder: {folder}";
        report.AppendLine(summary);
        File.WriteAllText(Path.Combine(folder, "layout-report.txt"), report.ToString(), new UTF8Encoding(false));
        Console.Out.WriteLine(summary);
        return failures == 0 ? 0 : 1;
    }

    /// <summary>The welcome page with every known language in its list: more than two stand in two columns, and the page has to hold them.</summary>
    private static int CheckLanguageList(SetupState template, string folder, StringBuilder report, ref int pictures)
    {
        var failures = 0;
        try
        {
            UiLang.Choices = TextFiles.Known;
            foreach (var dark in new[] { false, true })
            foreach (var scale in new[] { 1f, 1.5f, 2f })
            {
                UiLang.Current = UiLang.German;
                ThemeMode.Set(dark);
                var state = new SetupState { Info = template.Info, LicenceText = template.LicenceText, NoticeText = template.NoticeText, InstallDir = $@"C:\Users\Name\AppData\Local\{ProductInfo.Name}" };
                using var window = new SetupWindow(state, (_, _) => Task.CompletedTask, scale);
                var results = Capture(window, window.TestStates().Take(1), folder, $"languages-{(dark ? "dark" : "light")}-{scale * 100:0}");
                pictures += results.Pictures;
                failures += results.Failures;
                report.Append(results.Report);
                var listed = Descendants(window).OfType<HcChoice>().Count();
                if (listed != TextFiles.Known.Count)
                {
                    failures++;
                    report.AppendLine($"FAIL language list: {listed} of {TextFiles.Known.Count} languages are listed");
                }
            }
        }
        finally
        {
            UiLang.Choices = TextFiles.Offered;
        }
        return failures;
    }

    /// <summary>
    /// The text of the licence box (licence plus NOTICE) must read as plain text: no Markdown marks are left over, the headings are lines
    /// of their own and the NOTICE follows under its heading. The converted text is written to <c>licence-plain.txt</c> for a look.
    /// </summary>
    private static int CheckLicenceText(SetupState template, string folder, StringBuilder report)
    {
        if (template.LicenceText is not { } licence) return 0;
        var failures = 0;
        var plain = SetupWindow.LicenceWithNotice(licence, template.NoticeText, SetupTexts.NoticeHeading.En);
        File.WriteAllText(Path.Combine(folder, "licence-plain.txt"), plain, new UTF8Encoding(false));
        void Fail(string text)
        {
            failures++;
            report.AppendLine("FAIL licence text: " + text);
        }
        foreach (var mark in new[] { "#", "**", "`", "](", "[", "<http", "\r" })
        {
            if (plain.Contains(mark, StringComparison.Ordinal)) Fail($"the plain text still contains \"{mark}\"");
        }
        if (System.Text.RegularExpressions.Regex.IsMatch(plain, @"<[^<>\s]+>")) Fail("an angle-bracket link is left");
        if (System.Text.RegularExpressions.Regex.IsMatch(plain, @"^\s*(?:=+|-{3,})\s*$", System.Text.RegularExpressions.RegexOptions.Multiline)) Fail("a heading underline is left");
        if (!plain.Contains("\nAcceptance\n", StringComparison.Ordinal) || !plain.Contains("\nNo Liability\n", StringComparison.Ordinal)) Fail("a heading of the licence is not a line of its own");
        if (!plain.Contains("Required Notice: Copyright", StringComparison.Ordinal)) Fail("the Required Notice line is missing");
        if (template.NoticeText is not null && !plain.Contains(SetupTexts.NoticeHeading.En + "\n\n", StringComparison.Ordinal)) Fail("the NOTICE section has no heading");
        if (plain.Contains("\n\n\n", StringComparison.Ordinal)) Fail("more than one blank line in a row");
        return failures;
    }

    /// <summary>
    /// The licence page's agreement box: it is in the tab order and Space toggles it (the key handler runs as it does for a real key
    /// press), "Next" follows it in both directions and a language switch keeps the choice. Its colours reach the contrast the setup
    /// promises (3:1 for the box and the focus ring, 4.5:1 for texts) against the real page in light and dark.
    /// </summary>
    private static int CheckAgreementBox(SetupState template, StringBuilder report)
    {
        var failures = 0;
        void Fail(string text)
        {
            failures++;
            report.AppendLine("FAIL agreement box: " + text);
        }
        foreach (var palette in new[] { Palette.Light, Palette.Dark })
        {
            var mode = palette.IsDark ? "dark" : "light";
            var box = Draw.Contrast(HcCheck.OutlineColor(palette), palette.Page);
            var boxOnFill = Draw.Contrast(HcCheck.OutlineColor(palette), palette.Surface);
            var ticked = Draw.Contrast(palette.Accent, palette.Page);
            var mark = Draw.Contrast(palette.OnAccent, palette.Accent);
            var label = Draw.Contrast(palette.Text, palette.Page);
            var hint = Draw.Contrast(palette.Muted, palette.Page);
            var focus = Draw.Contrast(palette.Focus, palette.Page);
            report.AppendLine($"Agreement box {mode}: outline {box:0.00}:1 on the page and {boxOnFill:0.00}:1 on its fill, ticked box {ticked:0.00}:1, check mark {mark:0.00}:1, label {label:0.00}:1, hint {hint:0.00}:1, focus ring {focus:0.00}:1");
            if (box < 3 || boxOnFill < 3) Fail($"the outline is below 3:1 in {mode} mode");
            if (ticked < 3 || focus < 3) Fail($"the ticked box or the focus ring is below 3:1 in {mode} mode");
            if (mark < 4.5 || label < 4.5 || hint < 4.5) Fail($"a text or the check mark is below 4.5:1 in {mode} mode");
        }

        UiLang.Current = UiLang.English;
        ThemeMode.Set(false);
        var state = new SetupState { Info = template.Info, LicenceText = template.LicenceText, NoticeText = template.NoticeText, InstallDir = $@"C:\Users\Name\AppData\Local\{ProductInfo.Name}" };
        using var window = new SetupWindow(state, (_, _) => Task.CompletedTask, 1f);
        window.GoTo(1);
        var check = Descendants(window).OfType<HcCheck>().SingleOrDefault();
        if (check is null)
        {
            Fail("the licence page has no agreement box");
            return failures;
        }
        if (!check.TabStop) Fail("the box is not in the tab order");
        if (check.AccessibleRole != AccessibleRole.CheckButton) Fail("the box is not a check box for screen readers");
        if (window.Next.Enabled) Fail("\"Next\" is enabled before the licence is agreed");
        void Press(HcCheck target, Keys key) =>
            typeof(Control).GetMethod("OnKeyDown", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic)!.Invoke(target, [new KeyEventArgs(key)]);
        Press(check, Keys.Space);
        if (!check.Checked || !state.LicenceAgreed || !window.Next.Enabled) Fail("Space did not tick the box and enable \"Next\"");
        Press(check, Keys.Enter);
        if (!check.Checked) Fail("Enter toggled the box (only Space may)");
        Press(check, Keys.Space);
        if (check.Checked || state.LicenceAgreed || window.Next.Enabled) Fail("Space did not untick the box and disable \"Next\" again");
        // A rebuild of the page (language or theme switch) keeps the choice
        Press(check, Keys.Space);
        UiLang.Current = UiLang.German;
        var rebuilt = Descendants(window).OfType<HcCheck>().Single();
        if (!rebuilt.Checked || !window.Next.Enabled) Fail("a language switch lost the agreement");
        UiLang.Current = UiLang.English;
        return failures;
    }

    /// <summary>
    /// "Also remove settings" on the uninstall page: unticked by default, keyboard and screen reader like the agreement box, the state
    /// goes to the removal, a removal that leaves a file behind is reported on the done page without turning the uninstall into a
    /// failure, and the box's colours reach the same contrast as the agreement box (measured there, same control).
    /// </summary>
    private static int CheckRemoveSettingsBox(SetupState template, StringBuilder report)
    {
        var failures = 0;
        void Fail(string text)
        {
            failures++;
            report.AppendLine("FAIL remove-settings box: " + text);
        }
        UiLang.Current = UiLang.English;
        ThemeMode.Set(false);
        var asked = new List<bool>();
        var state = new UninstallState { DisplayVersion = template.Info.DisplayVersion, SizeText = "480 MB" };
        using var window = new UninstallWindow(state, (remove, _) =>
        {
            asked.Add(remove);
            return Task.FromResult<SettingsRemoval?>(remove ? new SettingsRemoval(2, ["settings.sqlite"], true) : null);
        }, 1f);
        var check = Descendants(window).OfType<HcCheck>().SingleOrDefault();
        if (check is null)
        {
            Fail("the confirm page has no box");
            return failures;
        }
        if (check.Checked || state.RemoveSettings) Fail("the box is ticked by default (the settings must stay unless the user asks)");
        if (!check.TabStop || check.AccessibleRole != AccessibleRole.CheckButton) Fail("the box is not in the tab order or not a check box for screen readers");
        if (check.Text != UninstallTexts.RemoveSettingsLabel.En) Fail($"the label is \"{check.Text}\"");
        var cardRemoved = () => Descendants(window).First(c => c.Name == "cardRemoved");
        var cardKept = () => Descendants(window).First(c => c.Name == "cardKept");
        var removedBefore = cardRemoved().GetType().GetProperty("Description")!.GetValue(cardRemoved()) as string;
        void Press(HcCheck target, Keys key) =>
            typeof(Control).GetMethod("OnKeyDown", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic)!.Invoke(target, [new KeyEventArgs(key)]);
        Press(check, Keys.Enter);
        if (check.Checked) Fail("Enter toggled the box (only Space may)");
        Press(check, Keys.Space);
        if (!check.Checked || !state.RemoveSettings) Fail("Space did not tick the box");
        var removedAfter = cardRemoved().GetType().GetProperty("Description")!.GetValue(cardRemoved()) as string;
        var keptAfter = cardKept().GetType().GetProperty("Description")!.GetValue(cardKept()) as string;
        if (removedAfter == removedBefore || removedAfter?.Contains("settings", StringComparison.Ordinal) != true) Fail("the \"Removed\" card does not name the settings after ticking");
        if (keptAfter?.Contains("settings", StringComparison.Ordinal) != false) Fail("the \"Kept\" card still names the settings after ticking");
        // A language switch keeps the choice
        UiLang.Current = UiLang.German;
        if (!Descendants(window).OfType<HcCheck>().Single().Checked) Fail("a language switch lost the choice");
        UiLang.Current = UiLang.English;

        window.RunUninstallAsync().GetAwaiter().GetResult();
        if (asked.Count != 1 || !asked[0]) Fail("the removal was not told to remove the settings");
        if (!state.Succeeded || state.Failed) Fail("a settings file left behind turned the uninstall into a failure");
        if (state.Settings is not { Complete: false }) Fail("the done page does not know what was left behind");
        var card = Descendants(window).FirstOrDefault(c => c.Name == "cardSettings");
        if (card is null) Fail("the done page does not report the file that could not be removed");
        else if ((card.GetType().GetProperty("Description")!.GetValue(card) as string)?.Contains("settings.sqlite", StringComparison.Ordinal) != true) Fail("the report does not name the file");
        foreach (var finding in Measure(window, "done-settings-check")) Fail(finding);

        // Not ticked: the removal is told not to touch the settings and the done page shows no settings card
        var plain = new UninstallState { DisplayVersion = template.Info.DisplayVersion, SizeText = "480 MB" };
        asked.Clear();
        using var other = new UninstallWindow(plain, (remove, _) =>
        {
            asked.Add(remove);
            return Task.FromResult<SettingsRemoval?>(null);
        }, 1f);
        other.RunUninstallAsync().GetAwaiter().GetResult();
        if (asked.Count != 1 || asked[0]) Fail("an unticked box still asked for the settings to be removed");
        if (Descendants(other).Any(c => c.Name == "cardSettings")) Fail("the done page reports settings that nobody asked to remove");
        return failures;
    }

    /// <summary>
    /// The removal of the settings on real files in a temporary data folder: only the known names go, a recovery folder with an entry
    /// is left alone, one without an entry loses its housekeeping files, a locked file is reported and nothing is followed through a link.
    /// </summary>
    /// <summary>
    /// The wait for Velopack's delayed folder deletion: a folder deleted after the normal time but inside the grace period is no error,
    /// a folder that stays is reported, and the progress callback keeps being called while waiting.
    /// </summary>
    private static int CheckFolderGoneWait(StringBuilder report)
    {
        var failures = 0;
        void Fail(string text)
        {
            failures++;
            report.AppendLine("FAIL folder-gone wait: " + text);
        }
        var root = Path.Combine(Path.GetTempPath(), ProductInfo.Name + "-wait-check-" + Guid.NewGuid().ToString("N"));
        var interval = TimeSpan.FromMilliseconds(20);
        try
        {
            // 1. Already gone: immediately true, no tick
            var ticks = 0;
            Task Tick() { ticks++; return Task.CompletedTask; }
            if (!UninstallEngine.WaitForFolderGoneAsync(Path.Combine(root, "none"), TimeSpan.FromSeconds(1), interval, Tick, CancellationToken.None).GetAwaiter().GetResult() || ticks != 0)
                Fail("case 1: a missing folder is not taken as gone");

            // 2. Deleted late (after the old 'normal' time, inside the total): no error, and the UI was kept moving meanwhile
            var late = Path.Combine(root, "late");
            Directory.CreateDirectory(late);
            File.WriteAllText(Path.Combine(late, "Update.exe"), "x");
            _ = Task.Run(async () =>
            {
                await Task.Delay(300);
                Directory.Delete(late, recursive: true);
            });
            ticks = 0;
            if (!UninstallEngine.WaitForFolderGoneAsync(late, TimeSpan.FromSeconds(5), interval, Tick, CancellationToken.None).GetAwaiter().GetResult())
                Fail("case 2: a folder deleted late is reported as left over");
            if (ticks < 3) Fail($"case 2: only {ticks} progress tick(s) while waiting");

            // 3. A real leftover: false after the limit, not before it
            var stay = Path.Combine(root, "stay");
            Directory.CreateDirectory(stay);
            File.WriteAllText(Path.Combine(stay, "Update.exe"), "x");
            var watch = System.Diagnostics.Stopwatch.StartNew();
            if (UninstallEngine.WaitForFolderGoneAsync(stay, TimeSpan.FromMilliseconds(400), interval, Tick, CancellationToken.None).GetAwaiter().GetResult())
                Fail("case 3: a real leftover is taken as gone");
            if (watch.ElapsedMilliseconds < 380) Fail($"case 3: gave up after {watch.ElapsedMilliseconds} ms, before the limit");

            // 4. An empty folder counts as gone
            var empty = Path.Combine(root, "empty");
            Directory.CreateDirectory(empty);
            if (!UninstallEngine.WaitForFolderGoneAsync(empty, TimeSpan.FromSeconds(1), interval, Tick, CancellationToken.None).GetAwaiter().GetResult())
                Fail("case 4: an empty folder is reported as left over");

            // 5. Defaults: 30 s normal plus 60 s grace = 90 s
            var engine = new UninstallEngine(null!);
            if (engine.FolderGone + engine.FolderGoneGrace != TimeSpan.FromSeconds(90)) Fail("case 5: the total wait is not 90 s");
        }
        finally
        {
            InstallEngine.TryDelete(root);
        }
        return failures;
    }

    private static int CheckLinkedFilesCleanup(StringBuilder report)
    {
        var failures = 0;
        void Fail(string text)
        {
            failures++;
            report.AppendLine("FAIL linked-files removal: " + text);
        }
        var root = Path.Combine(Path.GetTempPath(), ProductInfo.Name + "-linked-check-" + Guid.NewGuid().ToString("N"));
        string[] own = ["linked-files.json", "~linked-files.json.0a1b2c3d.tmp"];
        // Another length of the random part, no leading ~, a backup, a user's own file: all must stay.
        string[] unrelated = ["linked-files.json.bak", "my-linked-files.json", "~linked-files.json.0a1b.tmp", "linked-files.json.0a1b2c3d.tmp", "Preferences"];
        foreach (var name in own) if (!SessionCleanup.IsLinkedFilesFile(name)) Fail($"\"{name}\" is not recognised");
        foreach (var name in unrelated) if (SessionCleanup.IsLinkedFilesFile(name)) Fail($"\"{name}\" is taken for the memory of linked files");

        try
        {
            // 1. The memory and its leftover go (also read-only); everything else and the folder stay
            var session = Path.Combine(root, "case1", "session");
            Directory.CreateDirectory(Path.Combine(session, "GPUCache"));
            File.WriteAllText(Path.Combine(session, "GPUCache", "linked-files.json"), "x");
            foreach (var name in own.Concat(unrelated)) File.WriteAllText(Path.Combine(session, name), "x");
            File.SetAttributes(Path.Combine(session, own[0]), FileAttributes.ReadOnly);
            var result = SessionCleanup.RemoveLinkedFiles(session);
            if (!result.Complete || result.RemovedCount != own.Length) Fail($"case 1: {result}, [{string.Join(", ", result.NotRemoved)}]");
            foreach (var name in own) if (File.Exists(Path.Combine(session, name))) Fail($"case 1: \"{name}\" is still there");
            foreach (var name in unrelated) if (!File.Exists(Path.Combine(session, name))) Fail($"case 1: \"{name}\" was deleted");
            if (!File.Exists(Path.Combine(session, "GPUCache", "linked-files.json"))) Fail("case 1: a file in a sub-folder was deleted");

            // 2. A missing folder is nothing to do
            result = SessionCleanup.RemoveLinkedFiles(Path.Combine(root, "missing", "session"));
            if (!result.Complete || result.RemovedCount != 0) Fail("case 2: a missing folder is reported as a problem");

            // 3. The session folder is a junction: nothing behind it is touched and it is reported
            var behind = Path.Combine(root, "case3-behind");
            Directory.CreateDirectory(Path.Combine(root, "case3"));
            Directory.CreateDirectory(behind);
            File.WriteAllText(Path.Combine(behind, own[0]), "mine");
            var link = Path.Combine(root, "case3", "session");
            if (MakeJunction(link, behind))
            {
                result = SessionCleanup.RemoveLinkedFiles(link);
                if (!File.Exists(Path.Combine(behind, own[0]))) Fail("case 3: a file behind a junction was deleted");
                if (!result.NotRemoved.SequenceEqual(["session"])) Fail($"case 3: the junction is not reported: [{string.Join(", ", result.NotRemoved)}]");
            }
            else report.AppendLine("Linked-files removal: junction case skipped (mklink failed)");
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidOperationException)
        {
            Fail("the test itself failed: " + ex.Message);
        }
        finally
        {
            try
            {
                var link = Path.Combine(root, "case3", "session");
                if (Directory.Exists(link)) Directory.Delete(link, recursive: false);
                if (File.Exists(Path.Combine(root, "case1", "session", own[0]))) File.SetAttributes(Path.Combine(root, "case1", "session", own[0]), FileAttributes.Normal);
                if (Directory.Exists(root)) Directory.Delete(root, recursive: true);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                report.AppendLine("Linked-files removal: the temporary folder could not be cleaned up: " + root);
            }
        }
        report.AppendLine($"Linked-files removal on real files: {(failures == 0 ? "ok" : failures + " failure(s)")}");
        return failures;
    }

    private static int CheckSessionCleanup(StringBuilder report)
    {
        var failures = 0;
        void Fail(string text)
        {
            failures++;
            report.AppendLine("FAIL step memory removal: " + text);
        }
        var root = Path.Combine(Path.GetTempPath(), ProductInfo.Name + "-session-check-" + Guid.NewGuid().ToString("N"));
        var hex40 = new string('a', 40);
        var hex40b = new string('b', 40);
        var hex12 = "0a1b2c3d4e5f";
        string[] stepsFiles = ["key", hex40 + ".steps", hex40b + ".steps", hex40 + ".steps." + hex12 + ".tmp", hex40 + ".steps." + hex12 + ".open"];
        // Names a digest can never produce (wrong length, non-hex, another extension) or a user's own file: all must stay.
        string[] unrelated =
        [
            "key.bak", "diary.steps", (new string('a', 39)) + ".steps", (new string('a', 41)) + ".steps", (new string('g', 40)) + ".steps",
            hex40 + ".steps.bak", hex40 + ".steps." + hex12 + ".tmpx", hex40 + ".step", "notes.txt", "Keyfile",
        ];
        foreach (var name in stepsFiles) if (!SessionCleanup.IsStepsFile(name)) Fail($"\"{name}\" is not recognised as a step-memory file");
        foreach (var name in unrelated) if (SessionCleanup.IsStepsFile(name)) Fail($"\"{name}\" is taken for a step-memory file");
        if (SessionCleanup.IsStepsFile(@"..\key") || SessionCleanup.IsStepsFile("sub/key")) Fail("a path is taken for a file name");

        try
        {
            // 1. Known files go, everything else stays, the folder stays because it is not empty
            var steps = Path.Combine(root, "case1", "session", "saved-steps");
            Directory.CreateDirectory(steps);
            foreach (var name in stepsFiles.Concat(unrelated)) File.WriteAllText(Path.Combine(steps, name), "x");
            var result = SessionCleanup.Remove(steps);
            if (!result.Complete || result.RemovedCount != stepsFiles.Length) Fail($"case 1: {result}, [{string.Join(", ", result.NotRemoved)}]");
            foreach (var name in stepsFiles) if (File.Exists(Path.Combine(steps, name))) Fail($"case 1: \"{name}\" is still there");
            foreach (var name in unrelated) if (!File.Exists(Path.Combine(steps, name))) Fail($"case 1: \"{name}\" was deleted");
            if (!Directory.Exists(steps)) Fail("case 1: a folder that still holds other files was removed");

            // 2. Only the step memory in it: the emptied folder goes; the session folder above it (Chromium caches) stays untouched
            var session = Path.Combine(root, "case2", "session");
            steps = Path.Combine(session, "saved-steps");
            Directory.CreateDirectory(Path.Combine(session, "GPUCache"));
            File.WriteAllText(Path.Combine(session, "GPUCache", "data"), "x");
            Directory.CreateDirectory(steps);
            foreach (var name in stepsFiles) File.WriteAllText(Path.Combine(steps, name), "x");
            File.SetAttributes(Path.Combine(steps, "key"), FileAttributes.ReadOnly);
            result = SessionCleanup.Remove(steps);
            if (!result.Complete || result.RemovedCount != stepsFiles.Length) Fail($"case 2: {result}, [{string.Join(", ", result.NotRemoved)}]");
            if (Directory.Exists(steps)) Fail("case 2: the emptied saved-steps folder is still there");
            if (!File.Exists(Path.Combine(session, "GPUCache", "data"))) Fail("case 2: the session folder (Chromium caches) was touched");

            // 3. A locked file is reported, the others still go, the result says so (the uninstall does not fail because of it)
            steps = Path.Combine(root, "case3", "session", "saved-steps");
            Directory.CreateDirectory(steps);
            foreach (var name in stepsFiles) File.WriteAllText(Path.Combine(steps, name), "x");
            using (var held = new FileStream(Path.Combine(steps, "key"), FileMode.Open, FileAccess.Read, FileShare.None))
            {
                result = SessionCleanup.Remove(steps);
                if (result.Complete || !result.NotRemoved.SequenceEqual(["key"]) || result.RemovedCount != stepsFiles.Length - 1) Fail($"case 3: {result}, [{string.Join(", ", result.NotRemoved)}]");
            }
            if (File.Exists(Path.Combine(steps, hex40 + ".steps"))) Fail("case 3: a free file was not removed because another one was locked");
            if (!File.Exists(Path.Combine(steps, "key"))) Fail("case 3: the locked file is gone");

            // 4. A missing folder is no problem (nothing to do)
            result = SessionCleanup.Remove(Path.Combine(root, "missing", "session", "saved-steps"));
            if (!result.Complete || result.RemovedCount != 0) Fail("case 4: a missing folder is reported as a problem");

            // 5. A folder of the name of a step-memory file is not deleted and is reported; what is behind a junction stays
            steps = Path.Combine(root, "case5", "session", "saved-steps");
            Directory.CreateDirectory(Path.Combine(steps, hex40 + ".steps"));  // a folder, not a file
            File.WriteAllText(Path.Combine(steps, "key"), "x");
            result = SessionCleanup.Remove(steps);
            if (!result.NotRemoved.SequenceEqual([hex40 + ".steps"]) || result.RemovedCount != 1) Fail($"case 5: {result}, [{string.Join(", ", result.NotRemoved)}]");
            if (!Directory.Exists(Path.Combine(steps, hex40 + ".steps"))) Fail("case 5: a folder with a step-memory name was deleted");
            if (File.Exists(Path.Combine(steps, "key"))) Fail("case 5: the key next to the folder is still there");

            // 6. The saved-steps folder is itself a junction: nothing behind it is touched and it is reported
            var data6 = Path.Combine(root, "case6", "session");
            var behind = Path.Combine(root, "case6-behind");
            Directory.CreateDirectory(data6);
            Directory.CreateDirectory(behind);
            File.WriteAllText(Path.Combine(behind, "key"), "mine");
            File.WriteAllText(Path.Combine(behind, hex40 + ".steps"), "mine");
            var link = Path.Combine(data6, "saved-steps");
            if (MakeJunction(link, behind))
            {
                result = SessionCleanup.Remove(link);
                if (!File.Exists(Path.Combine(behind, "key")) || !File.Exists(Path.Combine(behind, hex40 + ".steps"))) Fail("case 6: a file behind a junction was deleted");
                if (!result.NotRemoved.SequenceEqual(["saved-steps"])) Fail($"case 6: the junction is not reported: [{string.Join(", ", result.NotRemoved)}]");
                if (!Directory.Exists(link)) Fail("case 6: the junction itself was deleted");
            }
            else report.AppendLine("Step memory removal: junction case skipped (mklink failed)");

            // 7. The session folder above is a junction: nothing behind it is touched and it is reported
            var behind7 = Path.Combine(root, "case7-behind");
            Directory.CreateDirectory(Path.Combine(behind7, "saved-steps"));
            File.WriteAllText(Path.Combine(behind7, "saved-steps", "key"), "mine");
            Directory.CreateDirectory(Path.Combine(root, "case7"));
            var session7 = Path.Combine(root, "case7", "session");
            if (MakeJunction(session7, behind7))
            {
                result = SessionCleanup.Remove(Path.Combine(session7, "saved-steps"));
                if (!File.Exists(Path.Combine(behind7, "saved-steps", "key"))) Fail("case 7: a file behind a linked session folder was deleted");
                if (!result.NotRemoved.SequenceEqual(["session"])) Fail($"case 7: the junction is not reported: [{string.Join(", ", result.NotRemoved)}]");
            }
            else report.AppendLine("Step memory removal: session junction case skipped (mklink failed)");
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidOperationException)
        {
            Fail("the test itself failed: " + ex.Message);
        }
        finally
        {
            try
            {
                foreach (var dir in Directory.Exists(root) ? Directory.EnumerateDirectories(root, "*", SearchOption.AllDirectories).Where(d => new DirectoryInfo(d).Attributes.HasFlag(FileAttributes.ReparsePoint)).ToList() : [])
                    Directory.Delete(dir, recursive: false);
                if (Directory.Exists(root)) Directory.Delete(root, recursive: true);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                report.AppendLine("Step memory removal: the temporary folder could not be cleaned up: " + root);
            }
        }
        report.AppendLine($"Step memory removal on real files: {(failures == 0 ? "ok" : failures + " failure(s)")}");
        return failures;
    }

    private static int CheckSettingsCleanup(StringBuilder report)
    {
        var failures = 0;
        void Fail(string text)
        {
            failures++;
            report.AppendLine("FAIL settings removal: " + text);
        }
        var root = Path.Combine(Path.GetTempPath(), ProductInfo.Name + "-cleanup-check-" + Guid.NewGuid().ToString("N"));
        string[] settingsFiles =
        [
            "settings.sqlite", "settings.sqlite-wal", "settings.sqlite-shm", "settings.sqlite-wal.before-check",
            "settings.damaged-20261211-143005.sqlite", "settings.damaged-20261211-143005.sqlite-wal", "settings.damaged-20261211-143005-2.sqlite-shm",
            "setup-choices.json", "setup-choices.json.tmp", "print-slicer.json", "~print-slicer.json.0a1b2c3d.tmp",
        ];
        string[] unrelated = ["notes.txt", "project.hcube", "Local State", "settings.sqlite.bak", "settings.damaged-x.sqlite", "setup-choices.json.old", "my-settings.sqlite",
            "print-slicer.json.bak", "~print-slicer.json.tmp", "~print-slicer.json.0a1b2c3.tmp", "my-print-slicer.json", "Halter.3mf"];
        string[] notSettings = [.. unrelated, "recovery-copy.json"];
        foreach (var name in settingsFiles) if (!SettingsCleanup.IsSettingsFile(name)) Fail($"\"{name}\" is not recognised as a settings file");
        foreach (var name in notSettings) if (SettingsCleanup.IsSettingsFile(name)) Fail($"\"{name}\" is taken for a settings file");
        if (SettingsCleanup.IsSettingsFile(@"..\settings.sqlite") || SettingsCleanup.IsSettingsFile("sub/settings.sqlite")) Fail("a path is taken for a file name");

        try
        {
            // 1. Known files go, everything else stays (also in sub folders), the data folder stays because it is not empty
            var data = Path.Combine(root, "case1");
            Directory.CreateDirectory(Path.Combine(data, "other"));
            foreach (var name in settingsFiles.Concat(unrelated)) File.WriteAllText(Path.Combine(data, name), "x");
            File.WriteAllText(Path.Combine(data, "other", "settings.sqlite"), "x");
            var recovery = Path.Combine(data, "recovery");
            Directory.CreateDirectory(Path.Combine(recovery, "instances"));
            File.WriteAllText(Path.Combine(recovery, "instances", new string('a', 32) + ".json"), "{}");
            File.WriteAllText(Path.Combine(recovery, "~abcdefgh12.json.0a1b2c3d.tmp"), "x");
            var result = SettingsCleanup.Remove(data);
            if (!result.Complete || result.RecoveryKept) Fail($"case 1 reports a problem: [{string.Join(", ", result.NotRemoved)}] recoveryKept={result.RecoveryKept}");
            if (result.RemovedCount != settingsFiles.Length + 2) Fail($"case 1 removed {result.RemovedCount} files, expected {settingsFiles.Length + 2}");
            foreach (var name in settingsFiles) if (File.Exists(Path.Combine(data, name))) Fail($"case 1: \"{name}\" is still there");
            foreach (var name in unrelated) if (!File.Exists(Path.Combine(data, name))) Fail($"case 1: \"{name}\" was deleted");
            if (!File.Exists(Path.Combine(data, "other", "settings.sqlite"))) Fail("case 1: a file of the same name in a sub folder was deleted");
            if (Directory.Exists(recovery)) Fail("case 1: an empty recovery folder (housekeeping only) is still there");

            // 2. Autosave entries: the recovery folder stays completely as it is, the settings go
            data = Path.Combine(root, "case2");
            recovery = Path.Combine(data, "recovery");
            Directory.CreateDirectory(Path.Combine(recovery, "instances"));
            File.WriteAllText(Path.Combine(data, "settings.sqlite"), "x");
            File.WriteAllText(Path.Combine(recovery, "AbCd1234Ef56.json"), "{}");
            File.WriteAllText(Path.Combine(recovery, "AbCd1234Ef56.0a1b2c3d.hcube"), "x");
            File.WriteAllText(Path.Combine(recovery, "instances", new string('b', 32) + ".json"), "{}");
            File.WriteAllText(Path.Combine(recovery, "~abcdefgh12.json.0a1b2c3d.tmp"), "x");
            result = SettingsCleanup.Remove(data);
            if (!result.Complete || !result.RecoveryKept || result.RemovedCount != 1) Fail($"case 2: {result}");
            if (Directory.EnumerateFileSystemEntries(recovery, "*", SearchOption.AllDirectories).Count() != 5) Fail("case 2: something in a recovery folder with entries was touched");
            if (File.Exists(Path.Combine(data, "settings.sqlite"))) Fail("case 2: the settings file is still there");

            // 3. A locked file is reported, the others still go, and the result says so (the uninstall does not fail because of it)
            data = Path.Combine(root, "case3");
            Directory.CreateDirectory(data);
            File.WriteAllText(Path.Combine(data, "settings.sqlite"), "x");
            File.WriteAllText(Path.Combine(data, "settings.sqlite-wal"), "x");
            File.WriteAllText(Path.Combine(data, "setup-choices.json"), "x");
            using (var held = new FileStream(Path.Combine(data, "settings.sqlite"), FileMode.Open, FileAccess.Read, FileShare.None))
            {
                result = SettingsCleanup.Remove(data);
                if (result.Complete || !result.NotRemoved.SequenceEqual(["settings.sqlite"]) || result.RemovedCount != 2) Fail($"case 3: {result}, [{string.Join(", ", result.NotRemoved)}]");
            }
            if (File.Exists(Path.Combine(data, "settings.sqlite-wal")) || File.Exists(Path.Combine(data, "setup-choices.json"))) Fail("case 3: a free file was not removed because another one was locked");
            if (!File.Exists(Path.Combine(data, "settings.sqlite"))) Fail("case 3: the locked file is gone");

            // 4. Everything gone and nothing else there: the empty data folder goes too; a missing folder is no problem
            data = Path.Combine(root, "case4");
            Directory.CreateDirectory(data);
            File.WriteAllText(Path.Combine(data, "settings.sqlite"), "x");
            result = SettingsCleanup.Remove(data);
            if (Directory.Exists(data) || !result.Complete) Fail("case 4: the empty data folder is still there");
            result = SettingsCleanup.Remove(Path.Combine(root, "missing"));
            if (!result.Complete || result.RemovedCount != 0) Fail("case 4: a missing data folder is reported as a problem");

            // 5. A junction in place of the recovery folder is not followed: what lies behind it stays, and it is reported
            data = Path.Combine(root, "case5");
            var behind = Path.Combine(root, "case5-behind");
            Directory.CreateDirectory(data);
            Directory.CreateDirectory(behind);
            File.WriteAllText(Path.Combine(behind, "~abcdefgh12.json.0a1b2c3d.tmp"), "x");
            File.WriteAllText(Path.Combine(data, "settings.sqlite"), "x");
            if (MakeJunction(Path.Combine(data, "recovery"), behind))
            {
                result = SettingsCleanup.Remove(data);
                if (!File.Exists(Path.Combine(behind, "~abcdefgh12.json.0a1b2c3d.tmp"))) Fail("case 5: a file behind a junction was deleted");
                if (!result.NotRemoved.SequenceEqual(["recovery"])) Fail($"case 5: the junction is not reported: [{string.Join(", ", result.NotRemoved)}]");
                if (File.Exists(Path.Combine(data, "settings.sqlite"))) Fail("case 5: the settings file next to the junction is still there");
                if (!Directory.Exists(Path.Combine(data, "recovery"))) Fail("case 5: the junction itself was deleted");
                // The same for a data folder that is itself a junction: only known names go, the folder link stays
                var link = Path.Combine(root, "case5-link");
                File.WriteAllText(Path.Combine(behind, "notes.txt"), "x");
                File.WriteAllText(Path.Combine(behind, "settings.sqlite"), "x");
                if (MakeJunction(link, behind))
                {
                    result = SettingsCleanup.Remove(link);
                    if (!File.Exists(Path.Combine(behind, "notes.txt")) || File.Exists(Path.Combine(behind, "settings.sqlite"))) Fail("case 5: a linked data folder lost another file or kept the settings");
                    if (!Directory.Exists(link)) Fail("case 5: the link of the data folder was deleted");
                }
                else report.AppendLine("Settings removal: junction case 2 skipped (mklink failed)");
            }
            else report.AppendLine("Settings removal: junction cases skipped (mklink failed)");

            // 6. The print cache: every plain file in it goes, also one of another name; the folder goes when it is empty then
            data = Path.Combine(root, "case6");
            var printCache = Path.Combine(data, "print-cache");
            Directory.CreateDirectory(printCache);
            File.WriteAllText(Path.Combine(data, "notes.txt"), "x");
            string[] cacheFiles = ["Halter.3mf", "Deckel.3mf", "~Halter.3mf.0a1b2c3d.tmp", "readme.txt"];
            foreach (var name in cacheFiles) File.WriteAllText(Path.Combine(printCache, name), "x");
            File.SetAttributes(Path.Combine(printCache, "Halter.3mf"), FileAttributes.ReadOnly);
            result = SettingsCleanup.Remove(data);
            if (!result.Complete || result.RemovedCount != cacheFiles.Length) Fail($"case 6: {result}, [{string.Join(", ", result.NotRemoved)}]");
            if (Directory.Exists(printCache)) Fail("case 6: the emptied print cache folder is still there");
            if (!File.Exists(Path.Combine(data, "notes.txt"))) Fail("case 6: a file next to the print cache was deleted");

            // 7. A sub-folder inside the print cache is not the program's: it and what is in it stay and are reported, the folder stays
            data = Path.Combine(root, "case7");
            printCache = Path.Combine(data, "print-cache");
            Directory.CreateDirectory(Path.Combine(printCache, "mine"));
            File.WriteAllText(Path.Combine(printCache, "mine", "keep.3mf"), "x");
            File.WriteAllText(Path.Combine(printCache, "Halter.3mf"), "x");
            result = SettingsCleanup.Remove(data);
            if (!result.NotRemoved.SequenceEqual(["print-cache\\mine"]) || result.RemovedCount != 1) Fail($"case 7: {result}, [{string.Join(", ", result.NotRemoved)}]");
            if (!File.Exists(Path.Combine(printCache, "mine", "keep.3mf"))) Fail("case 7: a file in a sub-folder of the print cache was deleted");
            if (File.Exists(Path.Combine(printCache, "Halter.3mf"))) Fail("case 7: a file of the print cache is still there");

            // 8. A junction in place of the print cache is not followed: what lies behind it stays, and it is reported
            data = Path.Combine(root, "case8");
            behind = Path.Combine(root, "case8-behind");
            Directory.CreateDirectory(data);
            Directory.CreateDirectory(behind);
            File.WriteAllText(Path.Combine(behind, "Halter.3mf"), "x");
            File.WriteAllText(Path.Combine(data, "print-slicer.json"), "{}");
            if (MakeJunction(Path.Combine(data, "print-cache"), behind))
            {
                result = SettingsCleanup.Remove(data);
                if (!File.Exists(Path.Combine(behind, "Halter.3mf"))) Fail("case 8: a file behind a junction was deleted");
                if (!result.NotRemoved.SequenceEqual(["print-cache"])) Fail($"case 8: the junction is not reported: [{string.Join(", ", result.NotRemoved)}]");
                if (File.Exists(Path.Combine(data, "print-slicer.json"))) Fail("case 8: the slicer file next to the junction is still there");
                if (!Directory.Exists(Path.Combine(data, "print-cache"))) Fail("case 8: the junction itself was deleted");
            }
            else report.AppendLine("Settings removal: print cache junction case skipped (mklink failed)");
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidOperationException)
        {
            Fail("the test itself failed: " + ex.Message);
        }
        finally
        {
            try
            {
                // Junctions first (a recursive delete must never see through them), then the rest
                foreach (var dir in Directory.Exists(root) ? Directory.EnumerateDirectories(root, "*", SearchOption.AllDirectories).Where(d => new DirectoryInfo(d).Attributes.HasFlag(FileAttributes.ReparsePoint)).ToList() : [])
                    Directory.Delete(dir, recursive: false);
                if (Directory.Exists(root)) Directory.Delete(root, recursive: true);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                report.AppendLine("Settings removal: the temporary folder could not be cleaned up: " + root);
            }
        }
        report.AppendLine($"Settings removal on real files: {(failures == 0 ? "ok" : failures + " failure(s)")}");
        return failures;
    }

    private static bool MakeJunction(string link, string target)
    {
        var start = new System.Diagnostics.ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "cmd.exe")) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
        start.ArgumentList.Add("/c");
        start.ArgumentList.Add("mklink");
        start.ArgumentList.Add("/J");
        start.ArgumentList.Add(link);
        start.ArgumentList.Add(target);
        using var process = System.Diagnostics.Process.Start(start);
        if (process is null) return false;
        process.WaitForExit(10000);
        return process.HasExited && process.ExitCode == 0 && Directory.Exists(link);
    }

    private static (int Pictures, int Failures, string Report) Capture(WizardWindow window, IEnumerable<(string Name, Action Show)> states, string folder, string tag)
    {
        var report = new StringBuilder();
        var failures = 0;
        var pictures = 0;
        List<(string Name, Rectangle Bounds)>? failedPage = null;
        List<(string Name, Rectangle Bounds)>? licencePage = null;
        List<Rectangle>? frame = null;
        List<(string Name, Rectangle Bounds)>? confirmPage = null;
        foreach (var (name, show) in states)
        {
            show();
            window.SavePicture(Path.Combine(folder, $"{tag}-{name}.png"));
            pictures++;
            // "Copied" / "Copy not possible" appearing under the error text must not move or resize anything on the page
            if (name == "failed")
            {
                failedPage = Descendants(window).Select(c => (c.Name, c.Bounds)).ToList();
            }
            else if (name.StartsWith("failed-copy", StringComparison.Ordinal) && failedPage is not null
                     && !Descendants(window).Select(c => (c.Name, c.Bounds)).SequenceEqual(failedPage))
            {
                failures++;
                report.AppendLine($"FAIL {tag}-{name}: the copy status moved or resized a control");
            }
            // Ticking "Also remove settings" (the cards change their words) must not move or resize anything on the confirm page
            if (name is "confirm" or "confirm-films") confirmPage = Descendants(window).Select(c => (c.Name, c.Bounds)).ToList();
            else if (name is "confirm-ticked" or "confirm-films-ticked" && confirmPage is not null && !Descendants(window).Select(c => (c.Name, c.Bounds)).SequenceEqual(confirmPage))
            {
                failures++;
                report.AppendLine($"FAIL {tag}-{name}: the box \"Also remove settings\" moved or resized a control");
            }
            // Ticking the agreement box (and the hint going away) must not move or resize anything on the licence page, and "Next" follows the box
            if (name.StartsWith("licence", StringComparison.Ordinal) && window.CurrentPage.GetType().Name == "LicencePage")
            {
                var agreed = name.Contains("agreed", StringComparison.Ordinal);
                var hint = Descendants(window).FirstOrDefault(c => c.Name == "lblAgreeHint")?.Text ?? string.Empty;
                if (licencePage is null) licencePage = Descendants(window).Select(c => (c.Name, c.Bounds)).ToList();
                else if (!Descendants(window).Select(c => (c.Name, c.Bounds)).SequenceEqual(licencePage))
                {
                    failures++;
                    report.AppendLine($"FAIL {tag}-{name}: the agreement box moved or resized a control");
                }
                if (window.Next.Enabled != agreed)
                {
                    failures++;
                    report.AppendLine($"FAIL {tag}-{name}: \"Next\" is {(window.Next.Enabled ? "enabled" : "disabled")} but the agreement is {(agreed ? "ticked" : "not ticked")}");
                }
                if (agreed == (hint.Length > 0))
                {
                    failures++;
                    report.AppendLine($"FAIL {tag}-{name}: the hint must show exactly while the agreement is not ticked");
                }
            }
            foreach (var finding in Measure(window, name))
            {
                failures++;
                report.AppendLine($"FAIL {tag}-{name}: {finding}");
            }
            var fixedParts = window.Controls.Cast<Control>().Where(c => c.Name is "btnNext" or "content" or "btnClose" or "btnTheme" or "btnMinimize").Select(c => c.Bounds).ToList();
            frame ??= fixedParts;
            if (!fixedParts.SequenceEqual(frame))
            {
                failures++;
                report.AppendLine($"FAIL {tag}-{name}: frame moved");
            }
        }
        return (pictures, failures, report.ToString());
    }

    private static IEnumerable<string> Measure(Control root, string stateName)
    {
        foreach (var control in Descendants(root))
        {
            if (control.Parent is { } parent && parent is not Form && !parent.ClientRectangle.Contains(control.Bounds))
                yield return $"{control.Name} sticks out of {parent.Name}";
            if (control is HcButton button && button.NeededWidth > button.Width)
                yield return $"{button.Name} \"{Shorten(button.Text)}\" needs {button.NeededWidth}px, has {button.Width}px";
            if (control is HcText text && text.Text.Length > 0 && text.NeededHeight > text.Height)
                yield return $"{text.Name} \"{Shorten(text.Text)}\" needs {text.NeededHeight}px, has {text.Height}px";
            if (control is HcFeature feature && feature.NeededHeight > feature.Height)
                yield return $"{feature.Name} \"{Shorten(feature.Text)}\" needs {feature.NeededHeight}px, has {feature.Height}px";
            if (control is HcScrollText scroll && scroll.Name is "txtFolderProblem" && scroll.Overflows && !stateName.Contains("unsafe", StringComparison.Ordinal))
                yield return $"{scroll.Name} scrolls in a normal state";
            // Cards with their own NeededHeight (the uninstall cards and the note row)
            if (control.GetType().GetProperty("NeededHeight") is { PropertyType: var t } property && t == typeof(int)
                && control is not HcText and not HcFeature && (int)property.GetValue(control)! > control.Height)
                yield return $"{control.Name} \"{Shorten(control.Text)}\" needs {(int)property.GetValue(control)!}px, has {control.Height}px";
        }
    }

    private static string Shorten(string text) => text.Length <= 60 ? text : text[..59] + "…";

    private static IEnumerable<Control> Descendants(Control root)
    {
        foreach (Control child in root.Controls)
        {
            yield return child;
            foreach (var grandChild in Descendants(child)) yield return grandChild;
        }
    }
}
