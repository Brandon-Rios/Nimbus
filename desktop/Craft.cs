using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace NimbusDesktop;

// The ArtCraft apps: where their MCP helpers ("<app>-cli.exe mcp") are, how each is started, and the one folder bots work in.
// Most apps keep an agent to that folder themselves (Confined). For the others, Check refuses paths outside it before they are sent.
// No Windows UI in this file, so desktop/bridge-test can use it on Linux. The ids are the same as in src/craftapps.ts.
public static class Craft
{
    // {folder} is filled in when the helper starts, so a change of folder needs no other change.
    const string Roots = "--automation-read-root \"{folder}\" --automation-write-root \"{folder}\"";
    public record App(string Id, string Name, string Arguments, bool Confined = true, string Note = "", string Page = "")
    {
        public string Cli => Id == "craftanything" ? "craft-anything-cli" : Id + "-cli";
        public string Site => Page.Length > 0 ? Page : "https://getartcraft.com/apps/" + Id;
    }
    const string NoHelper = "Its Windows version doesn’t include the helper bots need yet. It appears here once a version has it.";
    public static readonly App[] Apps =
    {
        new("photocraft", "PhotoCraft", "mcp --headless " + Roots),
        new("lightcraft", "LightCraft", "mcp \"{folder}\"", false),
        new("vectorcraft", "VectorCraft", "mcp --headless " + Roots),
        new("designcraft", "DesignCraft", "mcp --headless " + Roots),
        new("figcraft", "FigCraft", "mcp --headless " + Roots),
        new("stencilcraft", "StencilCraft", "mcp", false),
        new("texturecraft", "TextureCraft", "mcp --headless " + Roots),
        new("materialcraft", "MaterialCraft", "mcp " + Roots),
        new("anicraft", "AniCraft", "mcp " + Roots),
        new("filmcraft", "FilmCraft", "mcp", false),
        new("effectcraft", "EffectCraft", "mcp --headless " + Roots),
        new("soundcraft", "SoundCraft", "mcp " + Roots),
        new("loopcraft", "LoopCraft", "mcp " + Roots, true, NoHelper, "https://github.com/storytold/loopcraft/releases"),
        new("cadcraft", "CADCraft", "mcp --headless " + Roots),
        new("wordcraft", "WordCraft", "mcp --headless " + Roots),
        new("gridcraft", "GridCraft", "mcp", false),
        new("deckcraft", "DeckCraft", "mcp --headless " + Roots),
        new("pdfcraft", "PdfCraft", "mcp --compact " + Roots), // compact: 17 tools and a search instead of 217
        new("boxcraft", "BoxCraft", "mcp " + Roots, true, NoHelper, "https://github.com/storytold/boxcraft/releases"),
        new("craftanything", "Craft Anything", "mcp --project \"{folder}/Craft Anything.cany\"", false, "", "https://getartcraft.com/apps/craft-anything"),
    };
    public static App Find(string id) => Apps.FirstOrDefault(a => a.Id == id);

    public static string DefaultFolder => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Nimbus", "ArtCraft");
    // The folder without a slash at the end, or why it can't be used. Everything in it is open to the bots you allow.
    public static string Usable(string folder)
    {
        var at = Path.TrimEndingDirectorySeparator(Path.GetFullPath(folder));
        if (at.IndexOfAny(['"', '%']) >= 0 || at.Length > 200) throw new Exception("Choose a folder with a shorter, plain name");
        if (OperatingSystem.IsWindows() && new Uri(at).IsUnc) throw new Exception("Choose a folder on this PC, not on the network");
        if (Path.GetPathRoot(at) == at) throw new Exception("Choose a folder, not a whole drive");
        string[] no = [Env(Environment.SpecialFolder.Windows), Env(Environment.SpecialFolder.ProgramFiles), Env(Environment.SpecialFolder.ProgramFilesX86), Env(Environment.SpecialFolder.CommonApplicationData), Env(Environment.SpecialFolder.ApplicationData), Env(Environment.SpecialFolder.LocalApplicationData)];
        if (no.Any(n => n.Length > 0 && Inside(at, n))) throw new Exception("That folder belongs to Windows or its programs. Choose another one.");
        // Your whole profile, or a folder above any of these, would open up far more than artwork.
        if (no.Append(Env(Environment.SpecialFolder.UserProfile)).Any(n => n.Length > 0 && Inside(n, at))) throw new Exception("That folder holds your other files and settings. Make a new folder in it and choose that one.");
        return at;
    }
    static string Env(Environment.SpecialFolder f) => Environment.GetFolderPath(f);
    static readonly StringComparison Case = OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
    static string Slashes(string p) => p.Replace('\\', '/').TrimEnd('/');
    public static bool Inside(string path, string folder) => (Slashes(path) + "/").StartsWith(Slashes(folder) + "/", Case);

    // id -> its helper. The installer puts it beside the app; a portable copy has to be on PATH or set with "Connection…".
    public static Dictionary<string, string> Scan(Func<string, string> onPath)
    {
        var o = new Dictionary<string, string>();
        foreach (var a in Apps)
        {
            var exe = a.Cli + (OperatingSystem.IsWindows() ? ".exe" : "");
            var at = new[] { Path.Combine(Env(Environment.SpecialFolder.LocalApplicationData), "Programs"), Env(Environment.SpecialFolder.ProgramFiles) }
                .SelectMany(r => new[] { Path.Combine(r, "ArtCraft", a.Name, exe), Path.Combine(r, "ArtCraft", a.Name.Replace(" ", ""), exe), Path.Combine(r, a.Name, exe) })
                .FirstOrDefault(File.Exists) ?? onPath(exe);
            if (at.Length > 0) o[a.Id] = at;
        }
        return o;
    }

    public static string Fill(string arguments, string folder) => arguments.Replace("{folder}", folder);

    static readonly Regex Rooted = new(@"(?<![A-Za-z])[A-Za-z]:[\\/]|\\\\|^\s*[\\/](?![\\/\s]|$)|^\s*//(?=\w)|^\s*~[\\/]|^\s*[A-Za-z]:(?!\$?[A-Za-z]{1,3}\$?\d*\s*$)[^\s:\\/]+\.\w+\s*$");
    static readonly Regex Up = new(@"(^|[\\/])\.\.([\\/]|$)|\bfile:", RegexOptions.IgnoreCase);
    // For apps that would open any file on the PC: refuses a call that names a place outside the folder.
    // This reads the call; it can't see a link inside the folder that leads elsewhere.
    public static void Check(App app, JsonObject message, string folder)
    {
        if (app.Confined || (string)message["method"] != "tools/call") return;
        Look(message["params"]?["arguments"], 0);
        void Look(JsonNode n, int depth)
        {
            if (depth > 40) throw new Exception("That call is nested too deeply to check");
            if (n is JsonObject o) foreach (var (_, v) in o) Look(v, depth + 1);
            else if (n is JsonArray a) foreach (var v in a) Look(v, depth + 1);
            else if (n is JsonValue j && j.GetValueKind() == JsonValueKind.String)
            {
                var s = j.GetValue<string>();
                if (Up.IsMatch(s) || Rooted.Matches(s).Any(m => !Under(s[(m.Index + m.Length - m.Value.TrimStart().Length)..])))
                    throw new Exception($"{app.Name} may only use files in {folder}. Use a path inside it, such as \"picture.png\".");
            }
        }
        bool Under(string rest) { var f = Slashes(folder); rest = rest.Replace('\\', '/'); while (rest.Contains("//")) rest = rest.Replace("//", "/"); return rest.StartsWith(f, Case) && (rest.Length == f.Length || rest[f.Length] is '/' or '"' or '\''); }
    }
}
