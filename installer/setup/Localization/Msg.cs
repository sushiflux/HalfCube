using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace HalfCube.Setup.Localization;

/// <summary>
/// A user-facing text of the setup: its key in the text files (Localization/de.json and en.json, translations/&lt;id&gt;/setup.json) and the
/// values of its placeholders. The language is picked when the text is READ (<see cref="ToString"/>), so a window can switch language live.
/// </summary>
public readonly partial record struct Msg
{
    private readonly string? _key;
    private readonly string? _template;
    private readonly (string Name, object Value)[]? _values;

    public Msg(string key, params (string Name, object Value)[] values)
    {
        _key = key;
        _template = null;
        _values = values;
    }

    private Msg(string? key, string template, (string Name, object Value)[] values)
    {
        _key = key;
        _template = template;
        _values = values;
    }

    /// <summary>A text that is the same in every language: what the system reported, or a pattern that only arranges other texts.</summary>
    public static Msg Literal(string template, params (string Name, object Value)[] values) => new(null, template, values);

    /// <summary>The English text, for logs and the command line.</summary>
    public string En => Resolve(UiLang.English);

    public string Resolve(string language)
    {
        var values = _values ?? [];
        var template = _template ?? (_key is null ? string.Empty : TextFiles.Find(language, _key));
        if (_template is not null && values.Length == 0) return template;
        // One pass: a value that happens to hold braces (a path, a log) is never filled itself
        return Placeholder().Replace(template, match =>
        {
            var name = match.Groups[1].Value;
            if (name == "product") return ProductInfo.Name;
            foreach (var (n, value) in values)
                if (n == name) return value is Msg nested ? nested.Resolve(language) : Convert.ToString(value, System.Globalization.CultureInfo.InvariantCulture) ?? string.Empty;
            return match.Value;
        });
    }

    public override string ToString() => Resolve(UiLang.Current);

    public static implicit operator string(Msg message) => message.ToString();

    [GeneratedRegex(@"\{(\w+)\}")]
    private static partial Regex Placeholder();
}

/// <summary>
/// The text files inside the setup: one per language. German and English belong to the setup; the other languages are the data files of the program
/// (translations/&lt;id&gt;/setup.json), and a text one of them lacks is shown in English.
/// </summary>
internal static class TextFiles
{
    private static readonly Dictionary<string, Dictionary<string, string>> Loaded = [];

    /// <summary>Every language the program knows, in the order of translations/languages.json, with its own name.</summary>
    public static readonly IReadOnlyList<(string Id, string Name)> Known = ReadKnown();

    /// <summary>The languages whose translation is complete and checked (translations/offered.generated.json); only these can be chosen.</summary>
    public static readonly IReadOnlyList<(string Id, string Name)> Offered = ReadOffered();

    public static string Find(string language, string key) =>
        Of(language).TryGetValue(key, out var text) || Of(UiLang.English).TryGetValue(key, out text)
            ? text
            : throw new KeyNotFoundException($"The setup has no text \"{key}\".");

    /// <summary>The keys of a language's own file, for the layout check.</summary>
    public static IReadOnlyCollection<string> KeysOf(string language) => Of(language).Keys;

    private static Dictionary<string, string> Of(string language)
    {
        if (Loaded.TryGetValue(language, out var known)) return known;
        var texts = new Dictionary<string, string>(StringComparer.Ordinal);
        var own = language is UiLang.German or UiLang.English;
        using (var stream = Open(own ? $"texts-{language}.json" : $"texts-{language}\\setup.json"))
        {
            if (stream is not null)
            {
                using var json = JsonDocument.Parse(stream);
                // A data file holds every text under its full path, which starts with "setup"
                var root = json.RootElement;
                if (own) Collect(root, string.Empty, texts);
                else if (root.TryGetProperty("setup", out var setup)) Collect(setup, string.Empty, texts);
            }
        }
        return Loaded[language] = texts;
    }

    private static void Collect(JsonElement node, string path, Dictionary<string, string> into)
    {
        if (node.ValueKind != JsonValueKind.Object) return;
        foreach (var entry in node.EnumerateObject())
        {
            var key = path.Length == 0 ? entry.Name : path + "." + entry.Name;
            if (entry.Value.ValueKind == JsonValueKind.String) into[key] = entry.Value.GetString()!;
            else Collect(entry.Value, key, into);
        }
    }

    private static Stream? Open(string name) => typeof(TextFiles).Assembly.GetManifestResourceStream(name);

    private static List<(string Id, string Name)> ReadKnown()
    {
        using var stream = Open("languages.json") ?? throw new InvalidOperationException("The setup has no list of languages.");
        using var json = JsonDocument.Parse(stream);
        return [.. json.RootElement.EnumerateObject().Select(l => (l.Name, l.Value.GetProperty("name").GetString()!))];
    }

    private static List<(string Id, string Name)> ReadOffered()
    {
        using var stream = Open("offered.json") ?? throw new InvalidOperationException("The setup has no list of offered languages.");
        using var json = JsonDocument.Parse(stream);
        var ids = json.RootElement.EnumerateArray().Select(id => id.GetString()).ToHashSet();
        return [.. Known.Where(l => ids.Contains(l.Id))];
    }
}

/// <summary>The current language of the setup, one of the offered ones. Changing it raises <see cref="Changed"/>.</summary>
public static class UiLang
{
    public const string German = "de";
    public const string English = "en";

    private static string _current = FromWindows();

    public static string Current
    {
        get => _current;
        set
        {
            var normalized = Normalize(value) ?? English;
            if (normalized == _current) return;
            _current = normalized;
            Changed?.Invoke();
        }
    }

    public static event Action? Changed;

    /// <summary>The languages the welcome page lists; the layout check puts a longer list here than the program offers.</summary>
    internal static IReadOnlyList<(string Id, string Name)> Choices { get; set; } = TextFiles.Offered;

    /// <summary>The offered language a tag stands for ("it-IT" is "it"), otherwise null.</summary>
    public static string? Normalize(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var id = value.Trim().ToLowerInvariant().Split('-', '_')[0];
        return TextFiles.Offered.Any(l => l.Id == id) ? id : null;
    }

    /// <summary>The layout check looks at translations in progress too: any known language, offered or not.</summary>
    internal static void SetForCheck(string language)
    {
        if (language == _current) return;
        _current = language;
        Changed?.Invoke();
    }

    /// <summary>The Windows display language when the program offers it, otherwise English (the app's rule for the first start).</summary>
    public static string FromWindows()
    {
        try
        {
            // The user's display language, not CultureInfo (the setup runs with invariant globalization)
            var name = new StringBuilder(85);
            return LCIDToLocaleName(GetUserDefaultUILanguage(), name, name.Capacity, 0) > 0 ? Normalize(name.ToString()) ?? English : English;
        }
        catch (Exception ex) when (ex is DllNotFoundException or EntryPointNotFoundException)
        {
            return English;
        }
    }

    [DllImport("kernel32.dll")]
    private static extern ushort GetUserDefaultUILanguage();

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern int LCIDToLocaleName(uint locale, StringBuilder name, int capacity, uint flags);
}
