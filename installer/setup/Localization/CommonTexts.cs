namespace HalfCube.Setup.Localization;

/// <summary>Texts used by every window of the setup.</summary>
public static class CommonTexts
{
    /// <summary>"Mit ♥ gemacht" / "Made with ♥": the parts before and after the heart, which the window draws itself (green).</summary>
    public static (string Before, string After) MadeWithParts
    {
        get
        {
            var parts = new Msg("common.madeWith").ToString().Split('♥', 2);
            return (parts[0], parts.Length > 1 ? parts[1] : string.Empty);
        }
    }

    /// <summary>The sign between whole number and decimals ("," or "."); the setup runs with invariant globalization and cannot ask Windows for it.</summary>
    public static readonly Msg DecimalSign = new("common.decimalSign");

    public static readonly Msg Ok = new("common.ok");
    public static readonly Msg Cancel = new("common.cancel");
    public static readonly Msg Close = new("common.close");
    public static readonly Msg Yes = new("common.yes");
    public static readonly Msg No = new("common.no");
    public static readonly Msg Back = new("common.back");
    public static readonly Msg Next = new("common.next");
    public static readonly Msg Retry = new("common.retry");

    // Copying an error message (rule: every error message is copyable). The status texts share one fixed slot next to the button.
    public static readonly Msg Copy = new("common.copy");
    public static readonly Msg Copied = new("common.copied");
    public static readonly Msg CopyFailed = new("common.copyFailed");

    public static readonly Msg DialogInfo = new("common.dialogInfo");
    public static readonly Msg DialogQuestion = new("common.dialogQuestion");
    public static readonly Msg DialogWarning = new("common.dialogWarning");
    public static readonly Msg DialogError = new("common.dialogError");

    // Names of the title strip's buttons for screen readers (the words Windows uses for its own caption buttons)
    public static readonly Msg CaptionMinimize = new("common.captionMinimize");
    public static readonly Msg ThemeToLight = new("common.themeToLight");
    public static readonly Msg ThemeToDark = new("common.themeToDark");
}
