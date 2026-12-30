namespace NimbusDesktop;

// Which 3D tools are on this PC, and where to get the ones that aren't. The page only ever names a tool by its id:
// every address, command and download below is fixed here.
public static class ToolScan
{
    // Url / Command: how bots reach the app. Winget: Windows' own package installer. Site: for tools without one.
    public record Tool(string Id, string Name, string Url, string Command, string Arguments, int Port, string Winget, string Site, string Setup);
    public static readonly Tool[] Tools =
    [
        new("blender", "Blender", "", "uvx", "mcp-for-blender", 9876, "BlenderFoundation.Blender", "https://www.blender.org/download/", "Add the MCP for Blender add-on once: in Blender press N, open its tab and start its server."),
        new("unreal", "Unreal Engine", "http://127.0.0.1:8000/mcp", "", "", 0, "EpicGames.EpicGamesLauncher", "https://www.unrealengine.com/download", "Needs 5.8 or newer. Turn on the Unreal MCP and All Toolsets plugins, then Editor Preferences → Model Context Protocol → Auto Start Server."),
        new("wangp", "WanGP", "http://127.0.0.1:7866/mcp", "", "", 0, "", "https://github.com/deepbeepmeep/WanGP", ""),
        new("houdini", "Houdini", "", "", "", 0, "", "https://www.sidefx.com/download/", "Needs an MCP server for Houdini. Set its address or start command here."),
        new("unity", "Unity", "", "", "", 0, "Unity.UnityHub", "https://unity.com/download", "Needs an MCP server for Unity. Set its address or start command here."),
        new("godot", "Godot", "", "", "", 0, "GodotEngine.GodotEngine", "https://godotengine.org/download/windows/", "Needs an MCP server for Godot. Set its address or start command here."),
        new("maya", "Maya", "", "", "", 0, "", "https://www.autodesk.com/products/maya/overview", "Needs an MCP server for Maya. Set its address or start command here."),
        new("substance", "Substance 3D Painter", "", "", "", 0, "", "https://www.adobe.com/products/substance3d/apps/painter.html", "Needs an MCP server for Substance. Set its address or start command here."),
        .. Craft.Apps.Select(a => new Tool(a.Id, a.Name, "", a.Cli + ".exe", a.Arguments, 0, "", a.Site, a.Note)),
        new("uv", "uv", "", "", "", 0, "astral-sh.uv", "https://docs.astral.sh/uv/", ""),
        new("git", "Git", "", "", "", 0, "Git.Git", "https://git-scm.com/downloads/win", ""),
    ];
    public static Tool Find(string id) => Tools.FirstOrDefault(t => t.Id == id) ?? throw new Exception("Unknown tool");
    public static bool IsApp(string id) => id is not ("uv" or "git") && Tools.Any(t => t.Id == id);

    static string Dir(Environment.SpecialFolder f) => Environment.GetFolderPath(f);
    static IEnumerable<string> Sub(string dir, string pattern = "*") { try { return Directory.Exists(dir) ? Directory.GetDirectories(dir, pattern) : []; } catch { return []; } }
    static string Newest(IEnumerable<string> found) => found.Where(File.Exists).OrderByDescending(p => { try { return System.Diagnostics.FileVersionInfo.GetVersionInfo(p) is var v ? new Version(v.FileMajorPart, v.FileMinorPart, v.FileBuildPart) : new Version(); } catch { return new Version(); } }).FirstOrDefault() ?? "";
    // The user's and the PC's PATH as they are now: this program's own copy is from before a fresh install.
    static IEnumerable<string> Paths() => new[] { EnvironmentVariableTarget.Process, EnvironmentVariableTarget.User, EnvironmentVariableTarget.Machine }
        .SelectMany(t => (Environment.GetEnvironmentVariable("PATH", t) ?? "").Split(';', StringSplitOptions.RemoveEmptyEntries)).Append(Path.Combine(Dir(Environment.SpecialFolder.UserProfile), ".local", "bin"))
        .Append(Path.Combine(Dir(Environment.SpecialFolder.LocalApplicationData), "Microsoft", "WinGet", "Links")).Distinct(StringComparer.OrdinalIgnoreCase);
    public static string OnPath(string exe) { foreach (var d in Paths()) try { var p = Path.Combine(Environment.ExpandEnvironmentVariables(d.Trim('"')), exe); if (File.Exists(p)) return p; } catch { } return ""; }
    static IEnumerable<string> Steam(string game, string exe) => Drives().SelectMany(d => new[] { Path.Combine(d, "SteamLibrary"), Path.Combine(d, "Program Files (x86)", "Steam") }).Select(l => Path.Combine(l, "steamapps", "common", game, exe));
    static IEnumerable<string> Drives() { try { return DriveInfo.GetDrives().Where(d => d.DriveType == DriveType.Fixed && d.IsReady).Select(d => d.RootDirectory.FullName).ToArray(); } catch { return []; } }

    // id -> the program (or folder, for WanGP); missing when it isn't found
    public static Dictionary<string, string> Scan(string wangp)
    {
        var pf = Dir(Environment.SpecialFolder.ProgramFiles); var o = new Dictionary<string, string>();
        void Put(string id, string path) { if (path.Length > 0) o[id] = path; }
        Put("blender", Newest(Sub(Path.Combine(pf, "Blender Foundation")).Select(d => Path.Combine(d, "blender.exe")).Concat(Steam("Blender", "blender.exe"))));
        Put("unreal", Newest(Epic().Concat(Drives().SelectMany(d => new[] { Path.Combine(d, "Program Files", "Epic Games"), Path.Combine(d, "Epic Games") }).SelectMany(d => Sub(d, "UE_*"))).Select(d => Path.Combine(d, "Engine", "Binaries", "Win64", "UnrealEditor.exe"))));
        Put("unity", Newest(Sub(Path.Combine(pf, "Unity", "Hub", "Editor")).Select(d => Path.Combine(d, "Editor", "Unity.exe")).Append(Path.Combine(pf, "Unity Hub", "Unity Hub.exe"))));
        Put("houdini", Newest(Sub(Path.Combine(pf, "Side Effects Software"), "Houdini *").Select(d => Path.Combine(d, "bin", "houdini.exe"))));
        Put("maya", Newest(Sub(Path.Combine(pf, "Autodesk"), "Maya20*").Select(d => Path.Combine(d, "bin", "maya.exe"))));
        Put("substance", Newest(Sub(Path.Combine(pf, "Adobe"), "Adobe Substance 3D Painter*").Concat(Sub(Path.Combine(pf, "Allegorithmic"))).Select(d => Path.Combine(d, "Adobe Substance 3D Painter.exe"))));
        var godot = OnPath("godot.exe"); Put("godot", godot.Length > 0 ? godot : Newest(Sub(Path.Combine(Dir(Environment.SpecialFolder.LocalApplicationData), "Microsoft", "WinGet", "Packages"), "GodotEngine.*").Concat(Sub(pf, "Godot*")).SelectMany(d => { try { return Directory.GetFiles(d, "Godot*.exe"); } catch { return []; } }).Concat(Steam("Godot Engine", "godot.windows.opt.tools.64.exe"))));
        Put("uv", OnPath("uvx.exe")); Put("git", OnPath("git.exe") is { Length: > 0 } g ? g : Newest([Path.Combine(pf, "Git", "cmd", "git.exe")]));
        Put("wangp", WanGp.App(wangp) ?? FindWanGp()); foreach (var (id, at) in Craft.Scan(OnPath)) Put(id, at); return o;
    }
    // Where the Epic launcher put each engine, whatever drive that is on.
    static IEnumerable<string> Epic()
    {
        try { var f = Path.Combine(Dir(Environment.SpecialFolder.CommonApplicationData), "Epic", "UnrealEngineLauncher", "LauncherInstalled.dat");
            return File.Exists(f) ? System.Text.Json.Nodes.JsonNode.Parse(File.ReadAllText(f))["InstallationList"].AsArray().Where(x => ((string)x["AppName"] ?? "").StartsWith("UE_")).Select(x => (string)x["InstallLocation"]).ToArray() : []; }
        catch { return []; }
    }
    // Looks two folders deep on each drive and in your own folders, and where Pinokio keeps its apps.
    static string FindWanGp()
    {
        var home = Dir(Environment.SpecialFolder.UserProfile); var skip = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "Windows", "$Recycle.Bin", "System Volume Information", "Recovery", "PerfLogs", "ProgramData", "node_modules" };
        var roots = new[] { home, Path.Combine(home, "Desktop"), Path.Combine(home, "Documents"), Path.Combine(home, "Downloads") }.Concat(Drives()).ToList();
        foreach (var p in Drives().Append(home).SelectMany(d => Sub(Path.Combine(d, "pinokio", "api"), "*wan*"))) if (WanGp.App(p) is string a) return a;
        foreach (var r in roots) foreach (var one in Sub(r).Where(d => !skip.Contains(Path.GetFileName(d))).Take(300))
        {
            if (WanGp.App(one) is string a) return a;
            foreach (var two in Sub(one).Take(300)) if (WanGp.App(two) is string b) return b;
        }
        return "";
    }
}
