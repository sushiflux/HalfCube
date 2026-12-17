using System.Text.RegularExpressions;

namespace HalfCube.Setup;

/// <summary>What the removal of the step memory did: how many files went and the names that could not be removed (a locked file, a
/// sub-folder or a link where a file should be).</summary>
internal sealed record SessionRemoval(int RemovedCount, IReadOnlyList<string> NotRemoved)
{
    public bool Complete => NotRemoved.Count == 0;
}

/// <summary>
/// Removes the engine's step memory (<c>%LOCALAPPDATA%\HalfCube\session\saved-steps</c>, <see cref="SetupLayout.SavedStepsDir"/>) on
/// uninstall. These files are only recomputable data (results the engine kept so a document opens quickly the next time, never a project
/// or a setting), so every uninstall removes them, whether or not the box "Also remove settings" is ticked. The folder lives outside the
/// program folder, so Velopack removes it only when the program sits in its default folder; this makes it go in every case.
/// <para>
/// In the cautious style of <see cref="SettingsCleanup"/>: only files with known names are deleted (the per-folder key, the sealed
/// <c>.steps</c> files, and the <c>.tmp</c> / <c>.open</c> leftovers of an interrupted write or read, all named from a hex digest and so
/// never a user's own file), never a whole tree. Nothing is followed through a link: the folder itself, or a file or folder inside it that
/// is a symbolic link or junction, is left alone and reported. When the folder holds nothing but known files, it is removed once empty; the
/// <c>session</c> folder above it (Chromium's caches live there too) is never touched. A failure never throws and never blocks the uninstall.
/// </para>
/// </summary>
internal static class SessionCleanup
{
    private const RegexOptions Options = RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.ExplicitCapture;

    // The per-folder key (steps-store.ts KEY_FILE), a sealed file (<40 hex of an HMAC>.steps), and the leftovers of an interrupted write
    // or read (<...>.steps.<12 hex of randomBytes(6)>.tmp / .open). All names come from a digest, so none can be a file the user put here.
    private static readonly Regex StepsName = new(@"^(?:key|[0-9a-f]{40}\.steps(?:\.[0-9a-f]{12}\.(?:tmp|open))?)$", Options);

    /// <summary>True when a file name in the saved-steps folder is one the step memory writes (what the uninstall removes there).</summary>
    public static bool IsStepsFile(string name) => StepsName.IsMatch(name);

    /// <summary>
    /// Removes the step memory from <paramref name="savedStepsDir"/>. Never throws for a file that cannot be deleted (it is reported in
    /// the result); a missing folder is a result of its own (nothing to do).
    /// </summary>
    public static SessionRemoval Remove(string savedStepsDir)
    {
        var removed = 0;
        var notRemoved = new List<string>();
        try
        {
            if (!Directory.Exists(savedStepsDir)) return new SessionRemoval(0, []);

            // The folder may be a link the user set up to keep it elsewhere; then nothing in it is the program's to delete.
            if (IsLink(savedStepsDir)) return new SessionRemoval(0, [Path.GetFileName(savedStepsDir.TrimEnd('\\', '/'))]);

            foreach (var path in Directory.EnumerateFileSystemEntries(savedStepsDir))
            {
                var name = Path.GetFileName(path);
                if (StepsName.IsMatch(name)) DeleteFile(path, name);
            }

            // The folder goes only when it holds nothing else now and is itself no link; the session folder above it stays.
            if (!Directory.EnumerateFileSystemEntries(savedStepsDir).Any()) TryDeleteEmptyFolder(savedStepsDir);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            notRemoved.Add(Path.GetFileName(savedStepsDir.TrimEnd('\\', '/')));
        }
        return new SessionRemoval(removed, notRemoved);

        void DeleteFile(string path, string name)
        {
            try
            {
                var info = new FileInfo(path);
                // Never a folder of that name, never a link: those are not what the step memory writes.
                if (info.Attributes.HasFlag(FileAttributes.Directory) || info.Attributes.HasFlag(FileAttributes.ReparsePoint))
                {
                    notRemoved.Add(name);
                    return;
                }
                if (info.Attributes.HasFlag(FileAttributes.ReadOnly)) info.Attributes &= ~FileAttributes.ReadOnly;
                info.Delete();
                removed++;
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                notRemoved.Add(name);
            }
        }
    }

    private static bool IsLink(string path) => new FileInfo(path).Attributes.HasFlag(FileAttributes.ReparsePoint);

    private static void TryDeleteEmptyFolder(string folder)
    {
        try
        {
            Directory.Delete(folder, recursive: false);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // An empty leftover folder is harmless
        }
    }
}
