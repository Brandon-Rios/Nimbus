using System.Diagnostics;
using System.Drawing.Imaging;
using System.Net.Http.Json;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace NimbusDesktop;

// The PC link: connects out to Nimbus (/api/pc/poll), runs bot requests on this PC and sends results back.
// You're asked here before a bot uses a folder, runs a command, replaces a file or controls the screen.
// Always allow is remembered for that folder or that exact command.
public class PcLink
{
    readonly Config cfg;
    readonly MainForm ui;
    readonly HttpClient http;
    CancellationTokenSource stop = new();
    public StudioBridge Studio { get; }
    readonly SemaphoreSlim oneAtATime = new(1); // files, commands and the screen; 3D app calls run beside them
    readonly Dictionary<string, DateTime> screenUntil = new();
    double shotScale = 1; int shotLeft, shotTop;
    public string Status { get; private set; } = "starting";
    public event Action StatusChanged;

    public PcLink(Config cfg, MainForm ui)
    {
        this.cfg = cfg; this.ui = ui;
        var h = new HttpClientHandler
        {
            // Nimbus's HTTPS port uses its own certificate; this only ever talks to the server you set.
            ServerCertificateCustomValidationCallback = (req, cert, _, errors) => Pins.Check(cfg, req.RequestUri, cert, errors)
        };
        http = new HttpClient(h) { Timeout = TimeSpan.FromSeconds(45) };
        longHttp = new HttpClient(h, false) { Timeout = Timeout.InfiniteTimeSpan };
        Studio = new StudioBridge(cfg.Studio, cfg.Save, (who, action, detail, note, buttons) => ui.Ask(who, action, detail, note, buttons, false), longHttp, Signed);
    }
    readonly HttpClient longHttp; // renders and big files take longer than 45 seconds
    HttpRequestMessage Signed(HttpMethod how, string path) { var r = new HttpRequestMessage(how, cfg.Server + path); r.Headers.Add("x-nimbus-pc", cfg.Token); return r; }
    void SetStatus(string s) { if (s != Status) { Status = s; StatusChanged?.Invoke(); } }
    async Task Report(string id, string text)
    {
        try
        {
            using var post = new HttpRequestMessage(HttpMethod.Post, cfg.Server + "/api/pc/progress") { Content = new StringContent(new JsonObject { ["id"] = id, ["message"] = new JsonObject { ["text"] = text } }.ToJsonString(), Encoding.UTF8, "application/json") };
            post.Headers.Add("x-nimbus-pc", cfg.Token);
            await http.SendAsync(post, stop.Token);
        }
        catch { }
    }

    public void Start() => Task.Run(Loop);
    public void Stop() { stop.Cancel(); Studio.Dispose(); }

    public async Task<string> Pair(string code)
    {
        try
        {
            var r = await http.PostAsJsonAsync(cfg.Server + "/api/pc/pair", new { code, name = Environment.MachineName });
            var j = JsonNode.Parse(await r.Content.ReadAsStringAsync());
            if (!r.IsSuccessStatusCode) return (string)j?["error"] ?? r.StatusCode.ToString();
            cfg.Token = (string)j["token"]; cfg.Save();
            return null;
        }
        catch (Exception e) { return e.Message; }
    }

    // Link by approval: this PC asks Nimbus, you approve it in Server settings (any signed-in device),
    // and the key comes back to the secret only this PC holds. Returns null when linked, else the reason.
    public async Task<string> RequestLink(Action<string> showCheck)
    {
        try
        {
            var r = await http.PostAsJsonAsync(cfg.Server + "/api/pc/request", new { name = Environment.MachineName });
            var j = JsonNode.Parse(await r.Content.ReadAsStringAsync());
            if (!r.IsSuccessStatusCode) return (string)j?["error"] ?? r.StatusCode.ToString();
            string id = (string)j["id"], secret = (string)j["secret"];
            showCheck((string)j["check"]);
            for (int i = 0; i < 300; i++)
            {
                await Task.Delay(3000);
                JsonNode c;
                try { c = JsonNode.Parse(await (await http.PostAsJsonAsync(cfg.Server + "/api/pc/request/claim", new { id, secret })).Content.ReadAsStringAsync()); } catch { continue; }
                var st = (string)c?["status"];
                if (st == "approved") { cfg.Token = (string)c["token"]; cfg.Save(); return null; }
                if (st != "pending") return "the request was " + st;
            }
            return "nobody approved it in time";
        }
        catch (Exception e) { return e.Message; }
    }

    async Task Loop()
    {
        int wait = 2;
        while (!stop.IsCancellationRequested)
        {
            if (string.IsNullOrEmpty(cfg.Token)) { SetStatus("PC not linked"); await Task.Delay(3000); continue; }
            if (cfg.PcPaused) { SetStatus("PC access paused"); await Task.Delay(2000); continue; }
            try
            {
                using var req = new HttpRequestMessage(HttpMethod.Get, cfg.Server + "/api/pc/poll");
                req.Headers.Add("x-nimbus-pc", cfg.Token);
                req.Headers.Add("x-nimbus-polystrata", ModelLauncher.State(cfg));
                req.Headers.Add("x-nimbus-setup", "1");
                req.Headers.Add("x-nimbus-apps", Studio.Header);
                using var r = await http.SendAsync(req, stop.Token);
                if (r.StatusCode == System.Net.HttpStatusCode.Unauthorized)
                {
                    cfg.Token = ""; cfg.Save(); SetStatus("PC not linked");
                    ui.BeginInvoke(() => ui.Toast("This PC was removed from Nimbus. Use Link this PC to link it again."));
                    continue;
                }
                r.EnsureSuccessStatusCode();
                SetStatus("PC access on"); wait = 2;
                var job = JsonNode.Parse(await r.Content.ReadAsStringAsync())?["job"];
                if (job == null) continue;
                _ = Task.Run(() => Answer(job)); // keep polling: a render mustn't block everything else
            }
            catch (OperationCanceledException) when (stop.IsCancellationRequested) { return; }
            catch
            {
                SetStatus("can't reach Nimbus");
                await Task.Delay(TimeSpan.FromSeconds(wait));
                wait = Math.Min(60, wait * 2);
            }
        }
    }
    async Task Answer(JsonNode job)
    {
        var bridge = StudioBridge.Handles((string)job["cmd"] ?? "");
        var setup = (string)job["cmd"] == "model-setup";
        if (!bridge && !setup) await oneAtATime.WaitAsync();
        try
        {
                JsonObject result;
                if (cfg.PcPaused) result = new JsonObject { ["ok"] = false, ["error"] = "The user paused PC access" };
                else
                {
                    try
                    {
                        if (setup) result = await ModelSetup.Run(cfg, ui, job["args"] as JsonObject ?? new JsonObject(), text => Report((string)job["id"], text));
                        else result = bridge ? await Studio.Run((string)job["id"], (string)job["bot"] ?? "A bot", (string)job["cmd"], job["args"] as JsonObject ?? new JsonObject()) : Run(job);
                        result["ok"] = true;
                    }
                    catch (Exception e) { result = new JsonObject { ["ok"] = false, ["error"] = e.Message }; }
                }
                result["id"] = (string)job["id"];
                using var post = new HttpRequestMessage(HttpMethod.Post, cfg.Server + "/api/pc/result") { Content = new StringContent(result.ToJsonString(), Encoding.UTF8, "application/json") };
                post.Headers.Add("x-nimbus-pc", cfg.Token);
                using var done = await longHttp.SendAsync(post, stop.Token);
        }
        catch { } // Nimbus stops waiting on its own
        finally { if (!bridge && !setup) oneAtATime.Release(); }
    }

    // ---------- permissions ----------
    static string Full(string p) => Path.GetFullPath(Environment.ExpandEnvironmentVariables(p ?? ""));
    static readonly Regex Runs = new(@"^\.(exe|com|bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|msi|msix|appx|scr|pif|lnk|url|reg|hta|cpl|jar|py|pyw)$", RegexOptions.IgnoreCase);
    // Where saved assets pass between Nimbus and Blender or another 3D app. Bots may read and write files there without asking.
    static readonly string AssetFolder = Path.Combine(Config.Dir, "assets") + "\\";
    static bool InAssets(string folder)
    {
        if (!folder.StartsWith(AssetFolder, StringComparison.OrdinalIgnoreCase)) return false;
        for (var d = new DirectoryInfo(folder); d != null && d.FullName.Length >= AssetFolder.Length - 1; d = d.Parent)
            if (d.Exists && d.Attributes.HasFlag(FileAttributes.ReparsePoint)) return false; // a link could lead anywhere
        return true;
    }
    void NeedFolder(string bot, string folder, bool assets = false)
    {
        folder = Full(folder).TrimEnd('\\') + "\\";
        if (assets && (InAssets(folder) || Studio.CraftAllows(bot, folder))) return;
        lock (cfg) if (cfg.Folders.Any(g => g.Bot == bot && folder.StartsWith(g.Path, StringComparison.OrdinalIgnoreCase))) return;
        var a = ui.Ask(bot, "wants to use a folder on your PC", folder, "Always allow covers this folder and its subfolders for this bot.", new[] { "Always allow", "Just this once", "Don't allow" }, false);
        if (a == 2) throw new Exception($"The user didn't allow access to {folder}");
        if (a == 0) { lock (cfg) cfg.Folders.Add(new FolderGrant { Bot = bot, Path = folder }); cfg.Save(); }
    }
    void NeedScreen(string bot)
    {
        if (screenUntil.TryGetValue(bot, out var until) && until > DateTime.Now) return;
        if (ui.Ask(bot, "wants to see and control your screen", null, "Screenshots, mouse and keyboard for the next 30 minutes. Pause PC access in the tray to stop it sooner.", new[] { "Allow", "Don't allow" }, true) != 0)
            throw new Exception("The user didn't allow screen control");
        screenUntil[bot] = DateTime.Now.AddMinutes(30);
        ui.BeginInvoke(() => ui.Toast($"{bot} can control your screen for 30 minutes. Pause PC access in the tray to stop it."));
    }
    void NeedCommand(string bot, string command)
    {
        command = (command ?? "").Trim();
        lock (cfg) { cfg.Commands ??= new(); if (cfg.Commands.Any(g => g.Bot == bot && g.Command == command)) return; }
        var show = command.Length > 4000 ? command[..4000] + "…" : command;
        var a = ui.Ask(bot, "wants to run a PowerShell command", show, "Always allow covers this exact command for this bot.", new[] { "Always allow", "Just this once", "Don't allow" }, true);
        if (a == 2) throw new Exception("The user didn't allow it");
        if (a == 0) { lock (cfg) { cfg.Commands ??= new(); cfg.Commands.Add(new CommandGrant { Bot = bot, Command = command }); } cfg.Save(); }
    }
    // Listing or reading files with PowerShell is folder access. Only a few exact shapes skip the command prompt.
    static readonly Regex NamePipe = new(@"^\s*(%|ForEach-Object|foreach|Select-Object|select)\s+(-ExpandProperty\s+)?Name\s*$", RegexOptions.IgnoreCase);
    static bool Tokens(string s, out List<string> tokens)
    {
        tokens = new();
        for (int i = 0; i < s.Length;)
        {
            while (i < s.Length && char.IsWhiteSpace(s[i])) i++;
            if (i >= s.Length) break;
            if (s[i] is '\'' or '"')
            {
                var q = s[i++]; var start = i;
                while (i < s.Length && s[i] != q) i++;
                if (i >= s.Length) return false;
                tokens.Add(s[start..i]); i++;
                if (i < s.Length && !char.IsWhiteSpace(s[i])) return false;
            }
            else
            {
                var start = i;
                while (i < s.Length && !char.IsWhiteSpace(s[i])) i++;
                tokens.Add(s[start..i]);
            }
        }
        return true;
    }
    static bool TryPeek(string command, out string path, out bool list, out bool namesOnly)
    {
        path = ""; list = false; namesOnly = false;
        var c = (command ?? "").Trim();
        if (c.Length == 0 || c.IndexOfAny(new[] { ';', '&', '`', '$', '(', ')', '{', '}', '<', '>', '\n', '\r' }) >= 0) return false;
        var parts = c.Split('|');
        if (parts.Length > 2) return false;
        if (parts.Length == 2)
        {
            if (!NamePipe.IsMatch(parts[1])) return false;
            namesOnly = true;
        }
        if (!Tokens(parts[0], out var tokens) || tokens.Count == 0) return false;
        var cmd = tokens[0];
        list = cmd.Equals("Get-ChildItem", StringComparison.OrdinalIgnoreCase) || cmd.Equals("gci", StringComparison.OrdinalIgnoreCase) || cmd.Equals("dir", StringComparison.OrdinalIgnoreCase) || cmd.Equals("ls", StringComparison.OrdinalIgnoreCase);
        var read = cmd.Equals("Get-Content", StringComparison.OrdinalIgnoreCase) || cmd.Equals("gc", StringComparison.OrdinalIgnoreCase) || cmd.Equals("type", StringComparison.OrdinalIgnoreCase) || cmd.Equals("cat", StringComparison.OrdinalIgnoreCase);
        if (!list && !read) return false;
        if (read && namesOnly) return false;
        string found = null;
        for (int i = 1; i < tokens.Count; i++)
        {
            var t = tokens[i];
            if (list && t.Equals("-Name", StringComparison.OrdinalIgnoreCase)) { namesOnly = true; continue; }
            if (list && t.Equals("-Force", StringComparison.OrdinalIgnoreCase)) continue;
            if ((t.Equals("-Path", StringComparison.OrdinalIgnoreCase) || t.Equals("-LiteralPath", StringComparison.OrdinalIgnoreCase)) && i + 1 < tokens.Count)
            {
                if (found != null) return false;
                found = tokens[++i]; continue;
            }
            if (t.StartsWith("-") || found != null) return false;
            found = t;
        }
        path = found ?? (list ? Environment.GetFolderPath(Environment.SpecialFolder.UserProfile) : "");
        return path.Length > 0;
    }
    JsonObject PeekFiles(string bot, string path, bool list, bool namesOnly)
    {
        path = Environment.ExpandEnvironmentVariables(path ?? "");
        if (!list)
        {
            var p = Full(path);
            NeedFolder(bot, Path.GetDirectoryName(p), !(File.Exists(p) && File.GetAttributes(p).HasFlag(FileAttributes.ReparsePoint)));
            if (!File.Exists(p)) throw new Exception("File not found: " + p);
            if (new FileInfo(p).Length > 1_000_000) throw new Exception("Files over 1 MB: use read");
            var body = File.ReadAllText(p);
            if (body.Length > 100_000) body = body[..100_000] + "\n… (output cut)";
            return new JsonObject { ["text"] = body };
        }
        string dir, pattern = "*";
        if (path.IndexOfAny(new[] { '*', '?' }) >= 0)
        {
            dir = Path.GetDirectoryName(path); pattern = Path.GetFileName(path);
            if (string.IsNullOrEmpty(dir)) dir = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        }
        else
        {
            var p = Full(path);
            if (File.Exists(p) && !Directory.Exists(p))
            {
                NeedFolder(bot, Path.GetDirectoryName(p));
                return new JsonObject { ["text"] = Path.GetFileName(p) };
            }
            dir = p;
        }
        dir = Full(dir);
        NeedFolder(bot, dir);
        var items = new DirectoryInfo(dir).EnumerateFileSystemInfos(pattern).Take(500).ToList();
        var text = namesOnly ? string.Join("\n", items.Select(e => e.Name)) : string.Join("\n", items.Select(e => $"{(e is DirectoryInfo ? "d" : "-")} {e.Name}"));
        return new JsonObject { ["text"] = text };
    }
    void Confirm(string bot, string action, string detail, string yes, bool warn = false)
    {
        if (ui.Ask(bot, action, detail, null, new[] { yes, "Don't allow" }, warn) != 0) throw new Exception("The user didn't allow it");
    }

    // ---------- jobs ----------
    JsonObject Run(JsonNode job)
    {
        string bot = (string)job["bot"] ?? "A bot", cmd = (string)job["cmd"];
        var a = job["args"] as JsonObject ?? new JsonObject();
        string S(string k) => a[k]?.ToString() ?? "";
        switch (cmd)
        {
            case "model-control": return ModelLauncher.Control(cfg, S("action"), S("host"));
            case "info":
            {
                var screens = string.Join(", ", Screen.AllScreens.Select(s => $"{s.DeviceName} {s.Bounds.Width}x{s.Bounds.Height}{(s.Primary ? " (main)" : "")}"));
                List<string> folders; lock (cfg) folders = cfg.Folders.Where(g => g.Bot == bot).Select(g => g.Path).ToList();
                return new JsonObject { ["text"] = $"PC: {Environment.MachineName}  User: {Environment.UserName}  Home: {Environment.GetFolderPath(Environment.SpecialFolder.UserProfile)}\nScreens: {screens}\nFolders you may use: {(folders.Count > 0 ? string.Join(", ", folders) : "none yet (the user is asked the first time)")}" };
            }
            case "ls":
            {
                var p = Full(S("path")); NeedFolder(bot, p);
                var items = new JsonArray();
                foreach (var e in new DirectoryInfo(p).EnumerateFileSystemInfos().Take(500))
                    items.Add(new JsonObject { ["name"] = e.Name, ["dir"] = e is DirectoryInfo, ["size"] = e is FileInfo f ? f.Length : 0, ["modified"] = e.LastWriteTime.ToString("yyyy-MM-dd HH:mm") });
                return new JsonObject { ["items"] = items };
            }
            case "read":
            {
                var p = Full(S("path")); NeedFolder(bot, Path.GetDirectoryName(p), !(File.Exists(p) && File.GetAttributes(p).HasFlag(FileAttributes.ReparsePoint)));
                if (S("up").Length > 0) // big files stream straight to Nimbus
                {
                    using var big = File.OpenRead(p); Studio.Up(S("up"), big, stop.Token).GetAwaiter().GetResult();
                    return new JsonObject { ["message"] = "Sent" };
                }
                if (new FileInfo(p).Length > 40_000_000) throw new Exception("Files can be up to 40 MB");
                return new JsonObject { ["data"] = Convert.ToBase64String(File.ReadAllBytes(p)) };
            }
            case "write":
            {
                var p = Full(S("path"));
                if (Directory.Exists(p)) p = Path.Combine(p, Path.GetFileName(S("name")));
                var dir = Path.GetDirectoryName(p); NeedFolder(bot, dir, true);
                if (File.Exists(p)) Confirm(bot, "wants to replace a file", p, "Replace");
                Directory.CreateDirectory(dir);
                if (S("down").Length > 0)
                {
                    using var from = Studio.Down(S("down"), stop.Token).GetAwaiter().GetResult();
                    var part = p + ".nimbus-part";
                    try { using (var to = File.Create(part)) from.Content.CopyToAsync(to).GetAwaiter().GetResult(); File.Move(part, p, true); } finally { File.Delete(part); }
                }
                else File.WriteAllBytes(p, Convert.FromBase64String(S("data")));
                return new JsonObject { ["message"] = "Saved " + p };
            }
            case "open":
            {
                var t = S("path");
                if (Regex.IsMatch(t, "^https?://", RegexOptions.IgnoreCase)) Confirm(bot, "wants to open a web page", t, "Open");
                else
                {
                    t = Full(t); NeedFolder(bot, Directory.Exists(t) ? t : Path.GetDirectoryName(t));
                    // Opening a program or script runs it: ask like a command, even inside an allowed folder.
                    if (File.Exists(t) && Runs.IsMatch(Path.GetExtension(t))) Confirm(bot, "wants to run a program", t, "Run", true);
                }
                Process.Start(new ProcessStartInfo(t) { UseShellExecute = true });
                return new JsonObject { ["message"] = "Opened " + t };
            }
            case "run":
            {
                var c = S("command");
                if (TryPeek(c, out var peekPath, out var peekList, out var namesOnly)) return PeekFiles(bot, peekPath, peekList, namesOnly);
                NeedCommand(bot, c);
                var psi = new ProcessStartInfo("powershell.exe") { RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8 };
                psi.ArgumentList.Add("-NoProfile"); psi.ArgumentList.Add("-NonInteractive"); psi.ArgumentList.Add("-Command");
                psi.ArgumentList.Add("[Console]::OutputEncoding=[Text.Encoding]::UTF8; " + c);
                using var proc = Process.Start(psi);
                var outT = proc.StandardOutput.ReadToEndAsync(); var errT = proc.StandardError.ReadToEndAsync();
                if (!proc.WaitForExit(300_000)) { try { proc.Kill(true); } catch { } throw new Exception("The command ran over 5 minutes and was stopped"); }
                var text = (outT.Result + (errT.Result.Length > 0 ? "\n" + errT.Result : "")).TrimEnd();
                if (text.Length > 100_000) text = text[..100_000] + "\n… (output cut)";
                return new JsonObject { ["text"] = text + (proc.ExitCode != 0 ? $"\n(exit code {proc.ExitCode})" : "") };
            }
            case "screenshot":
            {
                NeedScreen(bot);
                var b = SystemInformation.VirtualScreen;
                using var full = new Bitmap(b.Width, b.Height);
                using (var g = Graphics.FromImage(full)) g.CopyFromScreen(b.Left, b.Top, 0, 0, full.Size);
                var scale = Math.Min(1.0, 1600.0 / b.Width);
                int w = (int)(b.Width * scale), h = (int)(b.Height * scale);
                using var small = new Bitmap(full, w, h);
                using var ms = new MemoryStream();
                var enc = ImageCodecInfo.GetImageEncoders().First(e => e.MimeType == "image/jpeg");
                using var ep = new EncoderParameters(1); ep.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 75L);
                small.Save(ms, enc, ep);
                shotScale = scale; shotLeft = b.Left; shotTop = b.Top;
                return new JsonObject { ["data"] = Convert.ToBase64String(ms.ToArray()), ["ext"] = "jpg", ["width"] = w, ["height"] = h };
            }
            case "move": NeedScreen(bot); MoveTo(a); return new JsonObject { ["message"] = "Moved" };
            case "click":
            {
                NeedScreen(bot); MoveTo(a); Thread.Sleep(60);
                var btn = S("button");
                uint down = btn == "right" ? 0x08u : 0x02u, up = btn == "right" ? 0x10u : 0x04u;
                for (int i = 0; i < (btn == "double" ? 2 : 1); i++) { mouse_event(down, 0, 0, 0, UIntPtr.Zero); mouse_event(up, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(80); }
                return new JsonObject { ["message"] = $"Clicked at {S("x")},{S("y")}" };
            }
            case "scroll": NeedScreen(bot); mouse_event(0x0800, 0, 0, (int)(120 * (double)a["amount"]), UIntPtr.Zero); return new JsonObject { ["message"] = "Scrolled" };
            case "type":
            {
                NeedScreen(bot);
                var t = Regex.Replace(S("text"), @"[+^%~(){}\[\]]", "{$0}");
                t = Regex.Replace(t, "\r?\n", "{ENTER}");
                ui.Invoke(() => SendKeys.SendWait(t));
                return new JsonObject { ["message"] = "Typed" };
            }
            case "key":
                NeedScreen(bot);
                foreach (var k in S("keys").Split(' ', StringSplitOptions.RemoveEmptyEntries)) { Press(k); Thread.Sleep(50); }
                return new JsonObject { ["message"] = "Pressed " + S("keys") };
            default: throw new Exception("Unknown command " + cmd);
        }
    }

    void MoveTo(JsonObject a)
    {
        SetCursorPos((int)(shotLeft + (double)a["x"] / shotScale), (int)(shotTop + (double)a["y"] / shotScale));
    }

    static readonly Dictionary<string, byte> VK = new(StringComparer.OrdinalIgnoreCase)
    {
        ["enter"] = 0x0D, ["return"] = 0x0D, ["tab"] = 0x09, ["esc"] = 0x1B, ["escape"] = 0x1B, ["space"] = 0x20, ["backspace"] = 0x08,
        ["delete"] = 0x2E, ["del"] = 0x2E, ["insert"] = 0x2D, ["home"] = 0x24, ["end"] = 0x23, ["pageup"] = 0x21, ["pagedown"] = 0x22,
        ["up"] = 0x26, ["down"] = 0x28, ["left"] = 0x25, ["right"] = 0x27, ["ctrl"] = 0x11, ["control"] = 0x11, ["alt"] = 0x12,
        ["shift"] = 0x10, ["win"] = 0x5B, ["windows"] = 0x5B, ["printscreen"] = 0x2C,
        ["f1"] = 0x70, ["f2"] = 0x71, ["f3"] = 0x72, ["f4"] = 0x73, ["f5"] = 0x74, ["f6"] = 0x75, ["f7"] = 0x76, ["f8"] = 0x77, ["f9"] = 0x78, ["f10"] = 0x79, ["f11"] = 0x7A, ["f12"] = 0x7B
    };
    static void Press(string combo)
    {
        var codes = combo.Split('+').Select(k => k.Trim()).Select(k => VK.TryGetValue(k, out var v) ? v : k.Length == 1 && char.IsLetterOrDigit(k[0]) ? (byte)char.ToUpperInvariant(k[0]) : throw new Exception("Unknown key: " + k)).ToList();
        foreach (var c in codes) keybd_event(c, 0, 0, UIntPtr.Zero);
        codes.Reverse();
        foreach (var c in codes) keybd_event(c, 0, 2, UIntPtr.Zero);
    }

    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern void mouse_event(uint f, int dx, int dy, int data, UIntPtr extra);
    [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint f, UIntPtr extra);
}
