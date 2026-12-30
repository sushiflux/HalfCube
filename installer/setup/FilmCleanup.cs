using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace HalfCube.Setup;

/// <summary>The calculated films on this computer: how many the program would list and how much room they take.</summary>
internal sealed record FilmsFound(int Count, long Bytes)
{
    public static readonly FilmsFound None = new(0, 0);
}

/// <summary>
/// The calculated films (<c>%LOCALAPPDATA%\HalfCube Data\films</c>, desktop/src/films/film-disk.ts): counts them for the uninstall
/// page and removes them on uninstall. A film is a folder named by 32 lower-case hex digits that holds <c>film.json</c>,
/// <c>program.json</c>, <c>scene.bin</c>, <c>motion.bin</c> and <c>pictures\</c>; <c>&lt;id&gt;.gone</c> is one the program was deleting.
/// <para>
/// In the style of <see cref="SessionCleanup"/>: only files with names the program writes are deleted, never a whole tree; a folder
/// goes only once it is empty. Nothing is followed through a link or junction. A film a running program has taken (its named pipe,
/// desktop/src/films/film-lock.ts) is left as it is. Whatever could not be removed is reported; nothing here throws.
/// </para>
/// </summary>
internal static class FilmCleanup
{
    private const RegexOptions Options = RegexOptions.CultureInvariant | RegexOptions.ExplicitCapture;
    private const string PicturesFolder = "pictures";
    private const string Description = "film.json";
    private const string PartSuffix = ".part";
    private const string GoneSuffix = ".gone";

    private static readonly Regex FolderName = new(@"^[0-9a-f]{32}(\.gone)?\z", Options);

    // The four files of a film and what an interrupted write of one leaves beside it
    private static readonly Regex FileName = new(@"^((film|program)\.json(\.[0-9a-f]{8}\.part)?|(scene|motion)\.bin(\.part)?)\z", Options);

    // <number>.<milliseconds>.<beginning of the SHA-256>.png, and the same while it is being written
    private static readonly Regex PictureName = new(@"^[0-9]{6}\.[0-9]{1,10}\.[0-9a-f]{32}\.png(\.[0-9a-f]{8}\.part)?\z", Options);

    private enum Outcome { Removed, Left, NotAFilm }

    /// <summary>
    /// The films below the given folders, counted as the program lists them: a folder with its description or with at least one finished
    /// picture (a damaged film is listed too). Deleted and never begun ones do not count. Reads only, never throws.
    /// </summary>
    public static FilmsFound Find(params string[] filmsDirs)
    {
        var count = 0;
        long bytes = 0;
        foreach (var filmsDir in filmsDirs)
        {
            try
            {
                if (!Directory.Exists(filmsDir) || IsLinked(filmsDir) is not null) continue;
                foreach (var folder in new DirectoryInfo(filmsDir).EnumerateDirectories())
                {
                    if (!FolderName.IsMatch(folder.Name) || folder.Name.EndsWith(GoneSuffix, StringComparison.Ordinal) || IsReparsePoint(folder)) continue;
                    try
                    {
                        var (isFilm, size) = Measure(folder);
                        if (!isFilm) continue;
                        count++;
                        bytes += size;
                    }
                    catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                    {
                        // A film that vanished or cannot be read right now is not counted
                    }
                }
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                // Counting is best effort
            }
        }
        return count == 0 ? FilmsFound.None : new FilmsFound(count, bytes);
    }

    /// <summary>
    /// Removes the films from <paramref name="filmsDir"/> and the folder itself once it is empty; the folder above it and everything
    /// else in there stay. <see cref="SessionRemoval.RemovedCount"/> counts film folders, <see cref="SessionRemoval.NotRemoved"/> names
    /// the folders that are still there (or the folder that is a link).
    /// </summary>
    public static SessionRemoval Remove(string filmsDir, Func<string, bool>? isTaken = null)
    {
        isTaken ??= IsTaken;
        var removed = 0;
        var notRemoved = new List<string>();
        try
        {
            if (!Directory.Exists(filmsDir)) return new SessionRemoval(0, []);
            // Through a link nothing is deleted, neither the films folder's nor the data folder's above it
            if (IsLinked(filmsDir) is { } link) return new SessionRemoval(0, [link]);

            foreach (var path in Directory.GetFileSystemEntries(filmsDir))
            {
                var name = Path.GetFileName(path);
                if (!FolderName.IsMatch(name)) continue;
                var outcome = RemoveFilm(path, isTaken);
                if (outcome == Outcome.Removed) removed++;
                else if (outcome == Outcome.Left) notRemoved.Add(name);
            }

            if (!Directory.EnumerateFileSystemEntries(filmsDir).Any()) SessionCleanup.TryDeleteEmptyFolder(filmsDir);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            notRemoved.Add(Path.GetFileName(filmsDir.TrimEnd('\\', '/')));
        }
        return new SessionRemoval(removed, notRemoved);
    }

    /// <summary>The name of the pipe a program holds while it works on the film in this folder (desktop/src/films/film-lock.ts).</summary>
    public static string LockName(string folder) =>
        "hc-film-" + Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(folder.ToLowerInvariant())))[..40];

    /// <summary>Whether a running program has the film. Looks at the list of pipes and connects to nothing.</summary>
    public static bool IsTaken(string folder)
    {
        try
        {
            return Directory.EnumerateFiles(@"\\.\pipe\", LockName(folder)).Any();
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException)
        {
            return false;
        }
    }

    private static (bool IsFilm, long Bytes) Measure(DirectoryInfo folder)
    {
        var isFilm = false;
        long bytes = 0;
        foreach (var file in folder.EnumerateFiles())
        {
            if (!FileName.IsMatch(file.Name) || IsReparsePoint(file)) continue;
            bytes += file.Length;
            if (file.Name == Description) isFilm = true;
        }
        var pictures = new DirectoryInfo(Path.Combine(folder.FullName, PicturesFolder));
        if (!pictures.Exists || IsReparsePoint(pictures)) return (isFilm, bytes);
        foreach (var file in pictures.EnumerateFiles())
        {
            if (!PictureName.IsMatch(file.Name) || IsReparsePoint(file)) continue;
            bytes += file.Length;
            if (!file.Name.EndsWith(PartSuffix, StringComparison.Ordinal) && file.Length > 0) isFilm = true;
        }
        return (isFilm, bytes);
    }

    private static Outcome RemoveFilm(string path, Func<string, bool> isTaken)
    {
        try
        {
            var folder = new DirectoryInfo(path);
            // A file of such a name is no film; a link where a film folder should be is reported and never entered
            if (!folder.Attributes.HasFlag(FileAttributes.Directory)) return Outcome.NotAFilm;
            if (IsReparsePoint(folder)) return Outcome.Left;
            if (isTaken(path)) return Outcome.Left;

            var entries = folder.GetFileSystemInfos();
            // A folder of that name that holds nothing of a film is not the program's (an empty one is what a film begins with)
            if (entries.Length > 0 && !entries.Any(e => FileName.IsMatch(e.Name) || (e.Name == PicturesFolder && e is DirectoryInfo))) return Outcome.NotAFilm;

            var failed = new List<string>();
            if (entries.FirstOrDefault(e => e.Name == PicturesFolder) is DirectoryInfo pictures && !IsReparsePoint(pictures))
            {
                foreach (var file in pictures.GetFileSystemInfos())
                    if (PictureName.IsMatch(file.Name)) SessionCleanup.DeleteFile(file.FullName, file.Name, failed);
                if (!pictures.EnumerateFileSystemInfos().Any()) SessionCleanup.TryDeleteEmptyFolder(pictures.FullName);
            }
            // The description goes last: an interrupted removal leaves a film the program still lists, not invisible leftovers
            foreach (var file in entries.Where(e => FileName.IsMatch(e.Name)).OrderBy(e => e.Name == Description ? 1 : 0))
                SessionCleanup.DeleteFile(file.FullName, file.Name, failed);

            if (!folder.EnumerateFileSystemInfos().Any()) SessionCleanup.TryDeleteEmptyFolder(path);
            return Directory.Exists(path) ? Outcome.Left : Outcome.Removed;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return Outcome.Left;
        }
    }

    /// <summary>The name of the folder that is a link (the films folder or the one above it), or null. Both must exist.</summary>
    private static string? IsLinked(string filmsDir)
    {
        var folder = new DirectoryInfo(filmsDir.TrimEnd('\\', '/'));
        if (folder.Parent is { } above && IsReparsePoint(above)) return above.Name;
        return IsReparsePoint(folder) ? folder.Name : null;
    }

    private static bool IsReparsePoint(FileSystemInfo entry) => entry.Attributes.HasFlag(FileAttributes.ReparsePoint);
}
