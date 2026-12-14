using System.Text.RegularExpressions;

namespace HalfCube.Setup;

/// <summary>
/// What "Also remove settings" did: how many files went, the names that could not be removed (a locked file, a link where a file or
/// folder should be) and whether autosave entries of the program's crash recovery were found and therefore left alone.
/// </summary>
internal sealed record SettingsRemoval(int RemovedCount, IReadOnlyList<string> NotRemoved, bool RecoveryKept)
{
    public bool Complete => NotRemoved.Count == 0;
}

/// <summary>
/// Removes the program's own settings from the data folder (<c>%APPDATA%\HalfCube</c>) after an uninstall the user asked this of.
/// Only files with known names are deleted, never a whole folder tree: the data folder is the program's userData and may hold other
/// things (the program's projects are elsewhere, but a user may keep files here). Nothing is followed through a link: a file or folder
/// that is a symbolic link or junction is not touched and is reported.
/// <para>
/// Removed: the settings file with its write-ahead log, shared-memory index and the copies of damaged files
/// (<c>settings.damaged-*</c>), the setup's first-start file <c>setup-choices.json</c>, the file in which "3D drucken" remembers the
/// slicers it found and the one the user chose (<c>print-slicer.json</c>), and the plain files of that feature's cache folder
/// <c>print-cache</c> (the 3MF files handed to the slicer; the program itself deletes every plain file there when the cache is emptied)
/// with the folder once it is empty; a sub-folder or link inside <c>print-cache</c> is not the program's and is left alone and reported.
/// The <c>recovery</c> folder holds autosaved copies of unsaved work: it is left completely alone while it contains an entry (a record or
/// its container); only when it holds no entry are its housekeeping files (instance markers, interrupted temporary writes) and the then
/// empty folders removed.
/// </para>
/// </summary>
internal static class SettingsCleanup
{
    public const string RecoveryFolder = "recovery";
    public const string PrintCacheFolder = "print-cache";
    private const string InstancesFolder = "instances";

    private const RegexOptions Options = RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.ExplicitCapture;

    // settings.sqlite, its WAL, shm and the (rare) rollback journal, the WAL copy taken before a damage check, damaged copies
    // (settings.damaged-<date>-<time>[-<n>].sqlite with -wal / -shm), the first-start file with its temporary name, and the slicer memory
    // of "3D drucken" with the temporary name of an interrupted atomic write (~print-slicer.json.<8 hex>.tmp).
    private static readonly Regex SettingsName = new(
        @"^(?:settings\.sqlite(?:-wal|-shm|-journal|-wal\.before-check)?"
        + @"|settings\.damaged-\d{8}-\d{6}(?:-\d+)?\.sqlite(?:-wal|-shm)?"
        + @"|setup-choices\.json(?:\.tmp)?"
        + @"|print-slicer\.json|~print-slicer\.json\.[0-9a-f]{8}\.tmp)$", Options);

    // Recovery: <id>.json (record) and <id>.<8 hex>.hcube (container), ids as the program generates them.
    private static readonly Regex RecoveryEntryName = new(@"^[A-Za-z0-9_-]{8,64}(?:\.json|\.[0-9a-f]{8}\.hcube)$", Options);

    // Recovery housekeeping: an interrupted atomic write (~<name>.<hex>.tmp) and an instance marker (<32 hex>.json).
    private static readonly Regex RecoveryTempName = new(@"^~[^\\/]+\.[0-9a-f]{8}\.tmp$", Options);
    private static readonly Regex InstanceMarkerName = new(@"^[0-9a-f]{32}\.json$", Options);

    /// <summary>True when a file name in the data folder belongs to the settings (what the box removes there).</summary>
    public static bool IsSettingsFile(string name) => SettingsName.IsMatch(name);

    /// <summary>
    /// Removes the settings from <paramref name="dataDir"/>. Never throws for a file that cannot be deleted (it is reported in the result);
    /// a missing folder is a result of its own (nothing to do).
    /// </summary>
    public static SettingsRemoval Remove(string dataDir)
    {
        var removed = 0;
        var notRemoved = new List<string>();
        var recoveryKept = false;
        try
        {
            if (!Directory.Exists(dataDir)) return new SettingsRemoval(0, [], false);

            // The data folder itself may be a link the user set up to keep it elsewhere; only names from the list below are deleted in it.
            foreach (var path in Directory.EnumerateFileSystemEntries(dataDir))
            {
                var name = Path.GetFileName(path);
                if (SettingsName.IsMatch(name)) DeleteFile(path, name);
            }

            // The print cache: every plain file directly in it (what the program's own "Leeren" deletes), then the folder when it is empty.
            // A folder link is not entered; a sub-folder or a link inside is reported by DeleteFile and stays.
            var printCache = Path.Combine(dataDir, PrintCacheFolder);
            if (Directory.Exists(printCache))
            {
                if (IsLink(printCache)) notRemoved.Add(PrintCacheFolder);
                else
                {
                    foreach (var path in Directory.EnumerateFileSystemEntries(printCache))
                        DeleteFile(path, PrintCacheFolder + "\\" + Path.GetFileName(path));
                    if (!Directory.EnumerateFileSystemEntries(printCache).Any()) TryDeleteEmptyFolder(printCache);
                }
            }

            var recovery = Path.Combine(dataDir, RecoveryFolder);
            if (Directory.Exists(recovery))
            {
                if (IsLink(recovery)) notRemoved.Add(RecoveryFolder);
                else recoveryKept = RemoveRecoveryHousekeeping(recovery);
            }

            // The data folder goes only when it is empty now (a plain delete fails on a folder with content) and is no link.
            if (!IsLink(dataDir) && !Directory.EnumerateFileSystemEntries(dataDir).Any()) TryDeleteEmptyFolder(dataDir);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            notRemoved.Add(Path.GetFileName(dataDir.TrimEnd('\\', '/')));
        }
        return new SettingsRemoval(removed, notRemoved, recoveryKept);

        void DeleteFile(string path, string name)
        {
            try
            {
                var info = new FileInfo(path);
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

        // Returns true when entries of unsaved work were found (nothing in the folder is touched then).
        bool RemoveRecoveryHousekeeping(string folder)
        {
            var names = Directory.EnumerateFileSystemEntries(folder).Select(p => Path.GetFileName(p)).ToList();
            if (names.Any(n => RecoveryEntryName.IsMatch(n))) return true;

            foreach (var name in names.Where(n => RecoveryTempName.IsMatch(n))) DeleteFile(Path.Combine(folder, name), RecoveryFolder + "\\" + name);

            var instances = Path.Combine(folder, InstancesFolder);
            if (Directory.Exists(instances))
            {
                if (IsLink(instances)) notRemoved.Add(RecoveryFolder + "\\" + InstancesFolder);
                else
                {
                    foreach (var path in Directory.EnumerateFileSystemEntries(instances))
                    {
                        var name = Path.GetFileName(path);
                        if (InstanceMarkerName.IsMatch(name)) DeleteFile(path, RecoveryFolder + "\\" + InstancesFolder + "\\" + name);
                    }
                    if (!Directory.EnumerateFileSystemEntries(instances).Any()) TryDeleteEmptyFolder(instances);
                }
            }
            if (!Directory.EnumerateFileSystemEntries(folder).Any()) TryDeleteEmptyFolder(folder);
            return false;
        }
    }

    private static bool IsLink(string path) => new FileInfo(path).Attributes.HasFlag(FileAttributes.ReparsePoint);

    /// <summary>Deletes a folder that is empty (a non-recursive delete); a folder that is not empty or locked simply stays.</summary>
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
