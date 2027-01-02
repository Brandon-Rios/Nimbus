using System.Diagnostics;
using System.Text.Json.Nodes;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;

namespace NimbusDesktop;

// This PC's settings, shown on Nimbus's own pages (3D Studio → Settings, and Settings → Your PC). A page sends
// { desktop: <number>, op, ... } and gets { desktop: <number>, ok, value | error } back.
// The page never sends a path or a command (except the asset folder to share, which AssetDrive checks and asks about): folders, programs and commands are chosen in a Windows dialog here, and
// an install is confirmed here first. So a page that was tampered with can't point Nimbus at another program.
public partial class MainForm
{
    Dictionary<string, string> found; Task scanning;
    StudioSettings Studio => cfg.Studio;

    // Only Nimbus's own main page, at exactly the server you set. Not a file or an app that server also hosts.
    bool FromNimbus(string source)
    {
        try { var a = new Uri(source); var b = new Uri(cfg.Server); return a.Scheme == b.Scheme && a.Authority.Equals(b.Authority, StringComparison.OrdinalIgnoreCase) && a.AbsolutePath is ("/" or "/index.html"); } catch { return false; }
    }
    async Task Settings(CoreWebView2 page, CoreWebView2WebMessageReceivedEventArgs e, JsonNode m)
    {
        if (!FromNimbus(e.Source) || m["desktop"] is not JsonValue n || !n.TryGetValue<int>(out var id)) return;
        var reply = new JsonObject { ["desktop"] = id };
        try { reply["value"] = await Do((string)m["op"] ?? "", m) ?? State(); reply["ok"] = true; }
        catch (Exception x) { reply.Remove("value"); reply["ok"] = false; reply["error"] = x.Message; }
        try { if (!IsDisposed) page.PostWebMessageAsJson(reply.ToJsonString()); } catch (Exception x) when (x is InvalidOperationException or ObjectDisposedException) { } // that window was closed meanwhile
    }
    void Rescan() { if (scanning is { IsCompleted: false }) return; var at = Studio.WanGp; scanning = Task.Run(() => { try { found = ToolScan.Scan(at); } catch { found ??= new(); } }).ContinueWith(_ => BeginInvoke(Adopt)); }
    // What was found fills in what you haven't chosen yourself.
    void Adopt()
    {
        lock (Studio)
        {
            if (Studio.Blender.Length == 0 && found.TryGetValue("blender", out var b)) Studio.Blender = b;
            if (Studio.WanGp.Length == 0 && found.TryGetValue("wangp", out var w)) Studio.WanGp = w;
        }
        cfg.Save(); pc.Studio.Refresh();
    }

    JsonObject State()
    {
        if (found == null) Rescan();
        var tools = new JsonArray(); List<AppGrant> on; lock (Studio) on = Studio.Apps.ToList();
        foreach (var t in ToolScan.Tools)
        {
            var g = on.FirstOrDefault(x => x.Id == t.Id); string at = null; found?.TryGetValue(t.Id, out at);
            if (t.Id == "wangp") at = WanGp.App(Studio.WanGp) ?? at; if (t.Id == "blender" && File.Exists(Studio.Blender)) at = Studio.Blender;
            tools.Add(new JsonObject { ["id"] = t.Id, ["name"] = t.Name, ["path"] = at ?? "", ["app"] = ToolScan.IsApp(t.Id), ["on"] = g != null, ["bots"] = g?.Bots.Count ?? 0, ["setup"] = t.Setup, ["site"] = t.Site, ["craft"] = Craft.Find(t.Id) != null, ["winget"] = t.Winget.Length > 0 || t.Id == "wangp",
                ["reach"] = g != null ? (g.Url.Length > 0 ? g.Url : (g.Command + " " + Craft.Fill(g.Arguments, pc.Studio.CraftFolder)).Trim()) : t.Url.Length > 0 ? t.Url : (t.Command + " " + t.Arguments).Trim() });
        }
        return new JsonObject
        {
            ["name"] = Environment.MachineName, ["craftFolder"] = pc.Studio.CraftFolder, ["scanned"] = found != null, ["scanning"] = scanning is { IsCompleted: false }, ["tools"] = tools, ["wangp"] = pc.Studio.Wan.State(),
            ["linked"] = !string.IsNullOrEmpty(cfg.Token), ["status"] = pc.Status, ["paused"] = cfg.PcPaused, ["folders"] = cfg.Folders.Count, ["commands"] = cfg.Commands?.Count ?? 0, ["startup"] = startWithWindows, ["autoUpdate"] = cfg.AutoUpdate, ["version"] = Updater.Current,
            ["latest"] = updater?.Latest ?? "", ["restart"] = updater?.Ready == true, ["update"] = updater?.State(), ["solo"] = cfg.Solo, ["server"] = cfg.Server, ["launcher"] = ModelLauncher.State(cfg),
        };
    }

    // Null means: answer with the new state.
    async Task<JsonNode> Do(string op, JsonNode m)
    {
        string S(string k) => m[k]?.ToString() ?? ""; bool on = S("on") == "true"; var wan = pc.Studio.Wan;
        switch (op)
        {
            case "state": return null;
            case "scan": found = null; Rescan(); pc.Studio.Wan.ReadPc(); return null;
            case "app": Grant(S("id"), on); return null;
            case "reach": Reach(S("id")); return null;
            case "install": Install(S("id")); return null;
            case "site": OpenExternal(ToolScan.Find(S("id")).Site); return null;
            case "forget-bots": lock (Studio) { foreach (var g in Studio.Apps) g.Bots.Clear(); Studio.Convert.Clear(); } cfg.Save(); return null;
            case "choose":
                if (S("id") == "blender")
                {
                    using var d = new OpenFileDialog { Title = "Choose blender.exe", Filter = "Blender|blender.exe" };
                    if (d.ShowDialog(this) == DialogResult.OK) { Studio.Blender = d.FileName; cfg.Save(); pc.Studio.Refresh(); }
                }
                else if (S("id") == "wangp")
                {
                    using var d = new FolderBrowserDialog { Description = "Choose the folder WanGP is installed in", UseDescriptionForTitle = true };
                    if (d.ShowDialog(this) != DialogResult.OK) return null;
                    var app = WanGp.App(d.SelectedPath) ?? throw new Exception("That folder has no WanGP in it. Choose the one with wgp.py.");
                    if (new Uri(app).IsUnc) throw new Exception("Choose a folder on this PC, not on the network");
                    if (await Working()) throw new Exception("WanGP is working on something. Try again when it's done.");
                    wan.Stop(); Studio.WanGp = app; cfg.Save(); pc.Studio.Refresh();
                }
                return null;
            case "craft-folder":
            {
                using var d = new FolderBrowserDialog { Description = "Choose the folder bots use with the ArtCraft apps. They can change every file in it.", UseDescriptionForTitle = true, SelectedPath = Directory.Exists(pc.Studio.CraftFolder) ? pc.Studio.CraftFolder : "" };
                if (d.ShowDialog(this) == DialogResult.OK) pc.Studio.SetCraftFolder(d.SelectedPath);
                return null;
            }
            case "craft-open": Directory.CreateDirectory(pc.Studio.CraftFolder); Process.Start(new ProcessStartInfo("explorer.exe") { ArgumentList = { pc.Studio.CraftFolder } }); return null;
            case "wangp-auto": Studio.WanGpAuto = on; cfg.Save(); pc.Studio.Refresh(); return null;
            case "wangp-idle": Studio.WanGpIdle = int.TryParse(S("minutes"), out var min) && min is >= 0 and <= 1440 ? min : throw new Exception("Use 0 to 1440 minutes"); cfg.Save(); return null;
            case "wangp-start":
            {
                var g = Studio.Apps.FirstOrDefault(x => x.Id == "wangp"); if (g == null) { Grant("wangp", true); g = Studio.Apps.First(x => x.Id == "wangp"); }
                if (g.Url.Length == 0) throw new Exception("WanGP is set to a start command. Set it to an address such as http://127.0.0.1:7866/mcp first.");
                _ = wan.Ensure(StudioBridge.Loopback(g.Url).Port, CancellationToken.None).ContinueWith(t => { _ = t.Exception; pc.Studio.Refresh(); }); return null; // the page watches the state
            }
            case "wangp-stop":
                if (await Working() && MessageBox.Show(this, "WanGP is still working. Stop it and lose that job?", "WanGP", MessageBoxButtons.YesNo, MessageBoxIcon.Warning) != DialogResult.Yes) return null;
                wan.Stop(); pc.Studio.Refresh(); return null;
            case "wangp-models": wan.ListModels(); return null;
            case "wangp-download": wan.Download(S("model")); return null;
            case "wangp-cancel": wan.CancelHelper(); return null;
            case "wangp-tune":
                if (await Working()) throw new Exception("WanGP is working on something. Change its settings when it's done.");
                wan.Stop(); wan.Tune(); return null;
            case "wangp-set": 
                if (await Working()) throw new Exception("WanGP is working on something. Change its settings when it's done.");
                wan.Stop(); wan.Set(S("key"), S("value")); return null; // it reads them the next time it starts
            case "pause": if (cfg.PcPaused != on) TogglePc(); return null;
            case "forget-folders": lock (cfg) cfg.Folders.Clear(); cfg.Save(); return null;
            case "forget-commands": lock (cfg) { cfg.Commands ??= new(); cfg.Commands.Clear(); } cfg.Save(); return null;
            case "startup": SetStartup(on); return null;
            case "auto-update": cfg.AutoUpdate = on; cfg.Save(); return null;
            case "update": BeginInvoke(UpdateNow); await Task.Delay(150); return null;
            case "drive": return await Task.Run(() => AssetDrive.State(cfg));
            case "drive-connect": AssetDrive.Connect(this, cfg, S("letter"), S("name")); return new JsonObject();
            case "drive-open": AssetDrive.Open(cfg, S("letter")); return new JsonObject();
            case "drive-disconnect": AssetDrive.Disconnect(cfg, S("letter")); return new JsonObject();
            case "asset-folder": return await AssetDrive.Choose(this, cfg);
            case "asset-share": await AssetDrive.Share(this, cfg, S("path")); return new JsonObject();
            case "launcher": ModelLauncher.Choose(this, cfg); return null;
            case "server": BeginInvoke(() => ConnectionDialog(null)); return null;
            case "mode": BeginInvoke(() => { if (MessageBox.Show(this, "Nimbus closes now. Then open Nimbus Setup from Start to switch.", "Nimbus", MessageBoxButtons.OKCancel) == DialogResult.OK) { quitting = true; Close(); } }); return null;
            default: throw new Exception("This Nimbus app is older than the page. Update it.");
        }
    }
    Task<bool> Working() => Task.Run(() => pc.Studio.WanWorking());

    void Grant(string id, bool on)
    {
        if (!ToolScan.IsApp(id)) throw new Exception("Unknown app"); var t = ToolScan.Find(id);
        string helper = null; var craft = Craft.Find(id) != null;
        if (on && craft && found?.TryGetValue(id, out helper) != true) throw new Exception($"{t.Name}'s helper program isn't on this PC. Install {t.Name}, then press Look again.");
        if (on && t.Url.Length + t.Command.Length == 0) { if (!Studio.Apps.Any(x => x.Id == id)) Reach(id); return; }
        lock (Studio)
        {
            if (!on) Studio.Apps.RemoveAll(x => x.Id == id);
            else if (!Studio.Apps.Any(x => x.Id == id)) Studio.Apps.Add(new AppGrant { Id = t.Id, Name = t.Name, Url = t.Url, Command = helper ?? t.Command, Arguments = t.Arguments, Port = t.Port });
        }
        cfg.Save(); pc.Studio.Refresh();
    }
    static string Line(string command, string arguments) => ((command.Contains(' ') ? $"\"{command}\"" : command) + " " + arguments).Trim();
    // Another address or start command: typed in a Windows dialog, never sent by the page.
    void Reach(string id)
    {
        if (!ToolScan.IsApp(id)) throw new Exception("Unknown app"); var t = ToolScan.Find(id); var old = Studio.Apps.FirstOrDefault(x => x.Id == id);
        var text = Prompt.Ask(t.Name, "MCP address on this PC, or the command that starts its MCP server:", old != null ? (old.Url.Length > 0 ? old.Url : Line(old.Command, old.Arguments)) : t.Url.Length > 0 ? t.Url : Line(Craft.Find(id) != null && found?.TryGetValue(id, out var helper) == true ? helper : t.Command, t.Arguments))?.Trim();
        if (string.IsNullOrEmpty(text)) return;
        var g = new AppGrant { Id = t.Id, Name = t.Name };
        if (text.StartsWith("http", StringComparison.OrdinalIgnoreCase)) { StudioBridge.Loopback(text); g.Url = text; }
        else { var c = System.Text.RegularExpressions.Regex.Match(text, "^(?:\"([^\"]+)\"|(\\S+))\\s*(.*)$"); g.Command = c.Groups[1].Value + c.Groups[2].Value; g.Arguments = c.Groups[3].Value; g.Port = t.Port; }
        // The same place keeps its "Always allow" answers; a changed one asks again.
        if (old != null && old.Url == g.Url && old.Command == g.Command && old.Arguments == g.Arguments) g.Bots = old.Bots;
        lock (Studio) { Studio.Apps.RemoveAll(x => x.Id == id); Studio.Apps.Add(g); } cfg.Save(); pc.Studio.Refresh();
    }

    // Installs run in a window you can see, so you can read the licence questions and answer them.
    void Install(string id)
    {
        var t = ToolScan.Find(id); if (id == "wangp") { InstallWanGp(); return; }
        if (t.Winget.Length == 0) { OpenExternal(t.Site); return; }
        if (ToolScan.OnPath("winget.exe") is not { Length: > 0 } && !File.Exists(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Microsoft", "WindowsApps", "winget.exe"))) { OpenExternal(t.Site); return; }
        var line = $"winget install --exact --id {t.Winget} --source winget";
        if (AskDialog.Ask("Nimbus", $"will install {t.Name} on this PC", line, "It opens a window where you can follow it and answer any questions." + (id == "unreal" ? " This installs the Epic Games Launcher; install Unreal Engine 5.8 or newer from its library." : id == "unity" ? " This installs Unity Hub; install an editor from it." : ""), new[] { "Install", "Cancel" }, false) != 0) return;
        Watch(Console(line, Environment.GetFolderPath(Environment.SpecialFolder.UserProfile)));
    }
    void InstallWanGp()
    {
        if (WanGp.App(Studio.WanGp) is string have)
        {
            var again = Path.Combine(have, "scripts", "install.bat"); if (!File.Exists(again)) throw new Exception("This copy of WanGP has no installer. Update WanGP, or finish its setup the way you installed it.");
            if (AskDialog.Ask("Nimbus", "will run WanGP's own installer", again, "Choose Automatic Install in the window that opens.", new[] { "Run it", "Cancel" }, false) == 0) Watch(Console("call scripts\\install.bat", have)); return;
        }
        if (found?.ContainsKey("git") != true) throw new Exception("WanGP's installer needs Git. Install Git first, then try again.");
        using var d = new FolderBrowserDialog { Description = "Where should WanGP go? It and its models can need hundreds of GB.", UseDescriptionForTitle = true };
        if (d.ShowDialog(this) != DialogResult.OK) return; var to = Path.Combine(d.SelectedPath, "WanGP");
        if (new Uri(to).IsUnc || to.IndexOfAny(['&', '%', '^', '!', '"', '|', '<', '>']) >= 0) throw new Exception("Choose a folder on this PC without special characters in its name");
        if (Directory.Exists(to)) throw new Exception(to + " already exists. Choose another place, or choose that folder if WanGP is in it.");
        long free = new DriveInfo(Path.GetPathRoot(to)).AvailableFreeSpace >> 30;
        if (AskDialog.Ask("Nimbus", "will download WanGP and run its installer", to, $"WanGP is a separate program by deepbeepmeep under the WanGP Community License 2.0, free for your own use. {free} GB is free on this drive. Choose Automatic Install in the window that opens.", new[] { "Install", "Cancel" }, false) != 0) return;
        Watch(Console($"\"{found["git"]}\" clone https://github.com/deepbeepmeep/WanGP.git \"{to}\" && cd /d \"{to}\" && call scripts\\install.bat", d.SelectedPath), () => { if (WanGp.App(to) is string app) { Studio.WanGp = app; cfg.Save(); } });
    }
    static Process Console(string line, string folder) => Process.Start(new ProcessStartInfo("cmd.exe", $"/d /s /c \"{line} & echo. & pause\"") { UseShellExecute = true, WorkingDirectory = folder });
    void Watch(Process p, Action then = null) => _ = p.WaitForExitAsync().ContinueWith(_ => BeginInvoke(() => { then?.Invoke(); found = null; Rescan(); pc.Studio.Refresh(); }));
}
