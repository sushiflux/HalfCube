using System.IO.Pipes;
using System.Text;
using HalfCube.Setup.Localization;
using HalfCube.Setup.Ui;

namespace HalfCube.Setup;

/// <summary>
/// The checks of the calculated films, all on temporary folders: counting and removing them (<see cref="FilmCleanup"/>), whose they are
/// and when they may go (<see cref="UninstallEngine.RemoveFilms"/>) and what the uninstall pages say about them.
/// </summary>
internal static partial class SetupLayoutCheck
{
    private static readonly string FilmA = new('a', 32);
    private static readonly string FilmB = new('b', 32);
    private static readonly string FilmPicture = "000000.12." + new string('c', 32) + ".png";

    /// <summary>A film as the program writes it: 4 files of 10 bytes and one picture of 20.</summary>
    private static string MakeFilm(string filmsDir, string id, int pictures = 1)
    {
        var folder = Path.Combine(filmsDir, id);
        Directory.CreateDirectory(Path.Combine(folder, "pictures"));
        foreach (var name in new[] { "film.json", "program.json", "scene.bin", "motion.bin" }) File.WriteAllText(Path.Combine(folder, name), new string('x', 10));
        for (var i = 0; i < pictures; i++) File.WriteAllText(Path.Combine(folder, "pictures", $"{i:000000}.12.{new string('c', 32)}.png"), new string('x', 20));
        return folder;
    }

    private static void RemoveCheckFolder(string root)
    {
        // Junctions first (a recursive delete must never see through them), then the rest
        foreach (var dir in Directory.Exists(root) ? Directory.EnumerateDirectories(root, "*", SearchOption.AllDirectories).Where(d => new DirectoryInfo(d).Attributes.HasFlag(FileAttributes.ReparsePoint)).ToList() : [])
            Directory.Delete(dir, recursive: false);
        InstallEngine.TryDelete(root);
    }

    private static int CheckFilmsCleanup(StringBuilder report)
    {
        var failures = 0;
        var cases = 0;
        void Fail(string text)
        {
            failures++;
            report.AppendLine("FAIL film removal: " + text);
        }
        var root = Path.Combine(Path.GetTempPath(), ProductInfo.Name + "-films-check-" + Guid.NewGuid().ToString("N"));
        string Films(string name) => Path.Combine(root, name, SetupLayout.DataFolderName, "films");
        try
        {
            // 1. Whole films, a damaged one (pictures only), one never begun and one being deleted: three of them are counted
            cases++;
            var films = Films("case1");
            MakeFilm(films, FilmA);
            MakeFilm(films, FilmB, pictures: 0);
            var damaged = new string('d', 32);
            Directory.CreateDirectory(Path.Combine(films, damaged, "pictures"));
            File.WriteAllText(Path.Combine(films, damaged, "pictures", FilmPicture), new string('x', 20));
            var begun = new string('e', 32);
            Directory.CreateDirectory(Path.Combine(films, begun, "pictures"));
            File.WriteAllText(Path.Combine(films, begun, "scene.bin.part"), "x");
            var gone = new string('f', 32) + ".gone";
            Directory.CreateDirectory(Path.Combine(films, gone));
            File.WriteAllText(Path.Combine(films, gone, "film.json"), "x");
            File.WriteAllText(Path.Combine(root, "case1", SetupLayout.DataFolderName, "other.txt"), "x");
            File.SetAttributes(Path.Combine(films, FilmA, "scene.bin"), FileAttributes.ReadOnly);
            var found = FilmCleanup.Find(films, Path.Combine(root, "missing"));
            if (found != new FilmsFound(3, 60 + 40 + 20)) Fail($"case 1: found {found}");
            var result = FilmCleanup.Remove(films);
            if (!result.Complete || result.RemovedCount != 5) Fail($"case 1: {result}, [{string.Join(", ", result.NotRemoved)}]");
            if (Directory.Exists(films)) Fail("case 1: the films folder is still there");
            if (!File.Exists(Path.Combine(root, "case1", SetupLayout.DataFolderName, "other.txt"))) Fail("case 1: something else in the data folder was touched");
            if (FilmCleanup.Find(films) != FilmsFound.None) Fail("case 1: films are still counted");

            // 2. What is no film stays: other names, a file of a film's name, a folder of that name with other content, own files inside a film
            cases++;
            films = Films("case2");
            var film = MakeFilm(films, FilmA);
            File.WriteAllText(Path.Combine(film, "holiday.mp4"), "x");
            File.WriteAllText(Path.Combine(film, "pictures", "mine.png"), "x");
            Directory.CreateDirectory(Path.Combine(films, "holiday"));
            File.WriteAllText(Path.Combine(films, "holiday", "film.json"), "x");
            MakeFilm(films, new string('E', 32));
            Directory.CreateDirectory(Path.Combine(films, FilmB));
            File.WriteAllText(Path.Combine(films, FilmB, "notes.txt"), "x");
            File.WriteAllText(Path.Combine(films, new string('d', 32)), "x");
            if (FilmCleanup.Find(films).Count != 1) Fail($"case 2: counted {FilmCleanup.Find(films).Count}");
            result = FilmCleanup.Remove(films);
            if (result.RemovedCount != 0 || !result.NotRemoved.SequenceEqual([FilmA])) Fail($"case 2: {result}, [{string.Join(", ", result.NotRemoved)}]");
            if (!File.Exists(Path.Combine(film, "holiday.mp4")) || !File.Exists(Path.Combine(film, "pictures", "mine.png"))) Fail("case 2: a file of the user inside a film was deleted");
            if (File.Exists(Path.Combine(film, "film.json"))) Fail("case 2: the film's own files are still there");
            foreach (var kept in new[] { Path.Combine("holiday", "film.json"), Path.Combine(new string('E', 32), "film.json"), Path.Combine(FilmB, "notes.txt"), new string('d', 32) })
                if (!File.Exists(Path.Combine(films, kept))) Fail($"case 2: \"{kept}\" was deleted");

            // 3. A locked picture: that film is reported, what is free goes, the other film goes completely
            cases++;
            films = Films("case3");
            MakeFilm(films, FilmA, pictures: 2);
            MakeFilm(films, FilmB);
            using (var held = new FileStream(Path.Combine(films, FilmA, "pictures", "000000.12." + new string('c', 32) + ".png"), FileMode.Open, FileAccess.Read, FileShare.None))
            {
                result = FilmCleanup.Remove(films);
                if (result.RemovedCount != 1 || !result.NotRemoved.SequenceEqual([FilmA])) Fail($"case 3: {result}, [{string.Join(", ", result.NotRemoved)}]");
            }
            if (File.Exists(Path.Combine(films, FilmA, "pictures", "000001.12." + new string('c', 32) + ".png"))) Fail("case 3: a free picture was not removed because another one was locked");
            if (Directory.Exists(Path.Combine(films, FilmB))) Fail("case 3: the other film is still there");

            // 4. A film a running program has (its named pipe) stays untouched, also while it is being calculated
            cases++;
            films = Films("case4");
            film = MakeFilm(films, FilmA);
            MakeFilm(films, FilmB);
            if (FilmCleanup.LockName(@"C:\Users\Name\Films\0123456789abcdef0123456789abcdef") != "hc-film-1f7f7ed51edf8d2f05b841aa81e9878d8470350d")
                Fail("case 4: the name of the lock differs from the program's");
            using (new NamedPipeServerStream(FilmCleanup.LockName(film), PipeDirection.InOut))
            {
                if (!FilmCleanup.IsTaken(film)) Fail("case 4: the lock is not seen");
                if (FilmCleanup.IsTaken(Path.Combine(films, FilmB))) Fail("case 4: a free film is taken for a locked one");
                result = FilmCleanup.Remove(films);
                if (result.RemovedCount != 1 || !result.NotRemoved.SequenceEqual([FilmA])) Fail($"case 4: {result}, [{string.Join(", ", result.NotRemoved)}]");
                if (Directory.GetFiles(film, "*", SearchOption.AllDirectories).Length != 5) Fail("case 4: something of the locked film was deleted");
            }
            if (FilmCleanup.IsTaken(film)) Fail("case 4: a released lock is still seen");
            if (!FilmCleanup.Remove(films).Complete || Directory.Exists(films)) Fail("case 4: the released film was not removed");

            // 5. Junctions: in place of a film, of its pictures, of the films folder and of the data folder nothing behind is touched
            cases++;
            var behind = Path.Combine(root, "case5-behind");
            MakeFilm(behind, FilmA);
            films = Films("case5");
            Directory.CreateDirectory(films);
            var half = Path.Combine(films, FilmB);
            Directory.CreateDirectory(half);
            File.WriteAllText(Path.Combine(half, "film.json"), "x");
            if (MakeJunction(Path.Combine(films, FilmA), Path.Combine(behind, FilmA)) && MakeJunction(Path.Combine(half, "pictures"), Path.Combine(behind, FilmA, "pictures")))
            {
                result = FilmCleanup.Remove(films);
                if (Directory.GetFiles(behind, "*", SearchOption.AllDirectories).Length != 5) Fail("case 5: a file behind a junction was deleted");
                if (!result.NotRemoved.SequenceEqual([FilmA, FilmB])) Fail($"case 5: {result}, [{string.Join(", ", result.NotRemoved)}]");

                Directory.CreateDirectory(Path.Combine(root, "case5b", SetupLayout.DataFolderName));
                if (MakeJunction(Films("case5b"), behind))
                {
                    if (FilmCleanup.Find(Films("case5b")) != FilmsFound.None) Fail("case 5: films are counted through a linked films folder");
                    result = FilmCleanup.Remove(Films("case5b"));
                    if (!result.NotRemoved.SequenceEqual(["films"])) Fail($"case 5: linked films folder: [{string.Join(", ", result.NotRemoved)}]");
                }
                var behindData = Path.Combine(root, "case5-behind-data");
                MakeFilm(Path.Combine(behindData, "films"), FilmA);
                Directory.CreateDirectory(Path.Combine(root, "case5c"));
                if (MakeJunction(Path.Combine(root, "case5c", SetupLayout.DataFolderName), behindData))
                {
                    result = FilmCleanup.Remove(Films("case5c"));
                    if (!result.NotRemoved.SequenceEqual([SetupLayout.DataFolderName])) Fail($"case 5: linked data folder: [{string.Join(", ", result.NotRemoved)}]");
                }
                if (Directory.GetFiles(behind, "*", SearchOption.AllDirectories).Length != 5 || Directory.GetFiles(behindData, "*", SearchOption.AllDirectories).Length != 5)
                    Fail("case 5: a file behind a linked folder was deleted");
            }
            else report.AppendLine("Film removal: junction cases skipped (mklink failed)");

        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidOperationException)
        {
            Fail("the test itself failed: " + ex.Message);
        }
        finally
        {
            RemoveCheckFolder(root);
        }
        report.AppendLine($"Film removal on real files: {cases} cases, {(failures == 0 ? "ok" : failures + " failure(s)")}");
        return failures;
    }

    /// <summary>
    /// Whose films they are and when they may go: only after they were named, only for the product's own app id, never from a test
    /// installation; the data folder goes once it is empty; no program folder may be chosen in it.
    /// </summary>
    private static int CheckFilmsOwnership(StringBuilder report)
    {
        var failures = 0;
        var cases = 0;
        void Fail(string text)
        {
            failures++;
            report.AppendLine("FAIL whose films: " + text);
        }
        var root = Path.Combine(Path.GetTempPath(), ProductInfo.Name + "-films-owner-check-" + Guid.NewGuid().ToString("N"));
        var roaming = Path.Combine(root, "roaming");
        static int Count(string folder) => Directory.Exists(folder) ? Directory.GetFiles(folder, "*", SearchOption.AllDirectories).Length : 0;
        try
        {
            // 1. The films lie outside the program folder, so the program's size and a replaced program folder never include them
            cases++;
            var local = Path.Combine(root, "case1");
            var layout = new SetupLayout(ProductInfo.Name, ProductInfo.Name, roaming, local);
            var program = Path.Combine(local, ProductInfo.Name);
            if (layout.DataDir != Path.Combine(local, ProductInfo.Name + " Data") || SetupLayout.IsWithin(layout.FilmsDir, program))
                Fail($"case 1: the films are in {layout.FilmsDir}");
            MakeFilm(layout.FilmsDir, FilmA);
            var padding = Path.Combine(program, "current", "program.bin");
            Directory.CreateDirectory(Path.GetDirectoryName(padding)!);
            using (var stream = new FileStream(padding, FileMode.CreateNew)) stream.SetLength(5L << 20);
            var state = UninstallState.For(layout, "1", program);
            if (state.Films.Count != 1 || state.SizeText != "5 MB") Fail($"case 1: {state.Films}, program size {state.SizeText}");

            // 2. Without a page (nothing named) they stay, also when the page found none
            cases++;
            foreach (var named in new[] { null, FilmsFound.None })
                if (UninstallEngine.RemoveFilms(layout, named).RemovedCount != 0 || Count(layout.FilmsDir) != 5) Fail($"case 2: removed although {named?.ToString() ?? "nothing"} was named");

            // 3. Named on the page: they go, and the empty data folder with them
            cases++;
            var result = UninstallEngine.RemoveFilms(layout, state.Films);
            if (!result.Complete || result.RemovedCount != 1 || Directory.Exists(layout.DataDir)) Fail($"case 3: {result}, data folder there: {Directory.Exists(layout.DataDir)}");
            if (!File.Exists(padding)) Fail("case 3: the program folder was touched");
            if (!UninstallEngine.RemoveFilms(layout, state.Films).Complete) Fail("case 3: nothing to remove is reported as a problem");

            // 4. A data folder that holds something else stays
            cases++;
            MakeFilm(layout.FilmsDir, FilmA);
            File.WriteAllText(Path.Combine(layout.DataDir, "other.txt"), "x");
            if (!UninstallEngine.RemoveFilms(layout, new FilmsFound(1, 1)).Complete || Directory.Exists(layout.FilmsDir) || !File.Exists(Path.Combine(layout.DataDir, "other.txt")))
                Fail("case 4: the data folder with another file");

            // 5. A test installation under another app id counts nothing and removes nothing, even when told to
            cases++;
            foreach (var id in new[] { ProductInfo.Name + ".Test", ProductInfo.Name + "Test", ProductInfo.Name + " Data" })
            {
                var other = new SetupLayout(id, ProductInfo.Name, roaming, Path.Combine(root, "case5"));
                if (!Directory.Exists(other.FilmsDir)) MakeFilm(other.FilmsDir, FilmA);
                var found = UninstallState.For(other, "1", Path.Combine(root, "case5", id, "nothing")).Films;
                if (found != FilmsFound.None) Fail($"case 5: \"{id}\" counts {found}");
                if (UninstallEngine.RemoveFilms(other, new FilmsFound(1, 100)).RemovedCount != 0 || Count(other.FilmsDir) != 5) Fail($"case 5: \"{id}\" removed films");
            }

            // 6. No program folder in the data folder (only names are compared, nothing is created)
            cases++;
            var data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), SetupLayout.DataFolderName);
            foreach (var refused in new[] { data, data + "\\", data.ToUpperInvariant(), Path.Combine(data, "films"), Path.Combine(data, "app") })
                if (SetupLayout.IsSafeProgramFolder(refused)) Fail($"case 6: {refused} is accepted");
            if (!SetupLayout.IsSafeProgramFolder(data + "2")) Fail("case 6: a folder whose name only begins like the data folder is refused");
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidOperationException)
        {
            Fail("the test itself failed: " + ex.Message);
        }
        finally
        {
            RemoveCheckFolder(root);
        }
        report.AppendLine($"Whose films and when they go: {cases} cases, {(failures == 0 ? "ok" : failures + " failure(s)")}");
        return failures;
    }

    /// <summary>The confirm page names films only when there are some, in one and many, and the done page reports leftovers.</summary>
    private static int CheckFilmsInWindow(SetupState template, StringBuilder report)
    {
        var failures = 0;
        void Fail(string text)
        {
            failures++;
            report.AppendLine("FAIL films on the pages: " + text);
        }
        ThemeMode.Set(false);
        foreach (var (language, many, one) in new[]
        {
            (UiLang.German, "2 berechnete Filme (1,3 GB). Als Video gespeicherte Filme bleiben erhalten.", "1 berechneter Film (1 MB). Als Video gespeicherte Filme bleiben erhalten."),
            (UiLang.English, "2 calculated films (1.3 GB). Films saved as videos are kept.", "1 calculated film (1 MB). Films saved as videos are kept."),
        })
        {
            UiLang.Current = language;
            foreach (var (found, sentence) in new[] { (FilmsFound.None, (string?)null), (new FilmsFound(2, 1_400_000_000), many), (new FilmsFound(1, 100), one) })
            {
                var state = new UninstallState { DisplayVersion = template.Info.DisplayVersion, SizeText = "480 MB", Films = found };
                using var window = new UninstallWindow(state, (_, _) => Task.FromResult<SettingsRemoval?>(null), 1f);
                var card = Descendants(window).First(c => c.Name == "cardRemoved");
                var text = (string)card.GetType().GetProperty("Description")!.GetValue(card)!;
                if (sentence is null ? text != UninstallTexts.RemovedText("480 MB").ToString() : !text.EndsWith("\n" + sentence, StringComparison.Ordinal))
                    Fail($"{language}, {found.Count} film(s): \"{text}\"");
                // Without films the page is laid out as before
                var kept = Descendants(window).First(c => c.Name == "cardKept");
                if (kept.Top != (found.Count == 0 ? 102 : 140)) Fail($"{language}, {found.Count} film(s): the second card starts at {kept.Top}");
                window.RunUninstallAsync().GetAwaiter().GetResult();
                if (Descendants(window).Any(c => c.Name == "cardFilms")) Fail($"{language}: a complete removal shows the card about leftovers");
                state.FilmsLeft = true;
                window.RebuildPage();
                if (!Descendants(window).Any(c => c.Name == "cardFilms")) Fail($"{language}: leftovers are not reported");
            }
        }
        report.AppendLine($"Films on the uninstall pages: {(failures == 0 ? "ok" : failures + " failure(s)")}");
        return failures;
    }
}
