using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace NimbusDesktop;

// A 3D app the PC's owner allowed. Url: an MCP server on this PC. Command: an MCP server Nimbus starts here.
// Only this PC's own Nimbus window writes these (DesktopSettings.cs). Nothing from the network can set an address or a command.
public class AppGrant
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Url { get; set; } = "";
    public string Command { get; set; } = "";
    public string Arguments { get; set; } = "";
    public int Port { get; set; }                       // the app listens here while it is open (for the status dot)
    public List<string> Bots { get; set; } = new();     // allowed without asking
}
public class StudioSettings
{
    public List<AppGrant> Apps { get; set; } = new();
    public string Blender { get; set; } = "";           // blender.exe, for converting .blend and USD files
    public List<string> Convert { get; set; } = new();  // bots that may convert without asking
    public string WanGp { get; set; } = "";             // your WanGP folder (WanGp.cs)
    public bool WanGpAuto { get; set; } = true;         // start it when a bot or a job needs it
    public string CraftFolder { get; set; } = "";       // where the ArtCraft apps open and save files (Craft.cs); empty: the default
    public int WanGpIdle { get; set; } = 20;            // minutes without work before Nimbus stops the one it started; 0: never
}

// Relays MCP between Nimbus and those apps, moves files, and converts models. No Windows UI in this file, so
// desktop/bridge-test can run it on Linux against a real Nimbus.
public sealed class StudioBridge : IDisposable
{
    public delegate int AskFn(string who, string action, string detail, string note, string[] buttons);
    readonly StudioSettings cfg; readonly Action save; readonly AskFn ask; readonly Func<HttpMethod, string, HttpRequestMessage> nimbusRequest; readonly HttpClient nimbus;
    readonly HttpClient local = new(new SocketsHttpHandler { UseProxy = false, AllowAutoRedirect = false, UseCookies = false, ConnectTimeout = TimeSpan.FromSeconds(5) }) { Timeout = Timeout.InfiniteTimeSpan };
    readonly ConcurrentDictionary<string, Session> sessions = new();
    readonly ConcurrentDictionary<string, CancellationTokenSource> jobs = new();
    readonly HashSet<string> cancelled = new(); readonly object askLock = new();
    readonly Dictionary<string, DateTime> once = new();
    volatile string status = "";
    public WanGp Wan { get; }
    int wanBusy; // calls to WanGP that are running now
    readonly CancellationTokenSource stop = new();

    // nimbus: an HttpClient without a time limit. request: makes a signed request to a Nimbus path.
    public StudioBridge(StudioSettings cfg, Action save, AskFn ask, HttpClient nimbus, Func<HttpMethod, string, HttpRequestMessage> request)
    {
        this.cfg = cfg; this.save = save; this.ask = ask; this.nimbus = nimbus; nimbusRequest = request; Wan = new WanGp(cfg);
        _ = Task.Run(async () => { while (!stop.IsCancellationRequested) { try { status = await Status(); } catch { } try { await Rest(); } catch { } try { await Task.Delay(10_000, stop.Token); } catch { } } });
    }
    public void Dispose() { stop.Cancel(); foreach (var j in jobs.Values) try { j.Cancel(); } catch { } foreach (var s in sessions.Values) s.Close(); sessions.Clear(); Wan.Dispose(); }
    public bool Busy => !jobs.IsEmpty;
    public static bool Handles(string cmd) => cmd is "mcp" or "mcp-close" or "job-cancel" or "app-get" or "app-put" or "convert";
    // Sent with every poll: which apps are allowed and open, and the GPU's free memory.
    public string Header => status.Length > 0 ? status : Pack(new JsonObject { ["apps"] = AppList(_ => false), ["convert"] = CanConvert, ["craftFolder"] = CraftFolder });
    bool CanConvert => cfg.Blender.Length > 0 && File.Exists(cfg.Blender);
    static string Pack(JsonObject o) => Convert.ToBase64String(Encoding.UTF8.GetBytes(o.ToJsonString()));
    List<AppGrant> Apps { get { lock (cfg) return cfg.Apps.ToList(); } }
    JsonArray AppList(Func<AppGrant, bool> open) { var a = new JsonArray(); foreach (var g in Apps) a.Add(new JsonObject { ["id"] = g.Id, ["name"] = g.Name, ["open"] = open(g), ["auto"] = g.Id == "wangp" ? g.Url.Length > 0 && Wan.Auto : IsCraft(g) && g.Url.Length == 0 && File.Exists(g.Command) }); return a; }
    // ---------- ArtCraft (Craft.cs) ----------
    static bool IsCraft(AppGrant g) => Craft.Find(g.Id) != null;
    public string CraftFolder => cfg.CraftFolder.Length > 0 ? cfg.CraftFolder : Craft.DefaultFolder;
    // A bot you let use an ArtCraft app already works in that folder, so moving assets in and out of it doesn't ask again.
    public bool CraftAllows(string bot, string folder)
    {
        if (!Craft.Inside(folder, CraftFolder) || !Apps.Any(g => IsCraft(g) && Allowed(bot, g))) return false;
        for (var d = new DirectoryInfo(folder); d != null && Craft.Inside(d.FullName, CraftFolder); d = d.Parent)
            if (d.Exists && d.Attributes.HasFlag(FileAttributes.ReparsePoint)) return false; // a link could lead anywhere
        return true;
    }
    bool Allowed(string bot, AppGrant g) { lock (cfg) if (g.Bots.Contains(bot)) return true; lock (askLock) return once.TryGetValue(bot + "\n" + g.Id, out var until) && until > DateTime.UtcNow; }
    // Another folder: every bot is asked again, and helpers that still use the old one stop.
    public void SetCraftFolder(string folder)
    {
        var at = Craft.Usable(folder); if (at == CraftFolder) return;
        lock (askLock) lock (cfg) { cfg.CraftFolder = at; foreach (var g in cfg.Apps.Where(IsCraft)) { g.Bots.Clear(); foreach (var k in once.Keys.Where(k => k.EndsWith("\n" + g.Id)).ToList()) once.Remove(k); } }
        foreach (var (k, s) in sessions) if (Craft.Find(s.App) != null && sessions.TryRemove(k, out var old)) old.Close();
        save(); Refresh();
    }
    static int PortOf(AppGrant g) => g.Port > 0 ? g.Port : Uri.TryCreate(g.Url, UriKind.Absolute, out var u) ? u.Port : 0;
    public static async Task<bool> Listening(int port)
    {
        if (port <= 0) return false;
        try { using var c = new TcpClient(); using var t = new CancellationTokenSource(700); await c.ConnectAsync(IPAddress.Loopback, port, t.Token); return true; } catch { return false; }
    }
    async Task<string> Status()
    {
        var open = new HashSet<string>(); foreach (var g in Apps) if (await Listening(PortOf(g))) open.Add(g.Id);
        return Pack(new JsonObject { ["apps"] = AppList(g => open.Contains(g.Id)), ["gpu"] = await Gpu(), ["convert"] = CanConvert, ["craftFolder"] = CraftFolder });
    }
    public void Refresh() => status = "";
    // Before a call: WanGP is started if it isn't open and you let Nimbus do that.
    async Task Wake(AppGrant g, CancellationToken ct)
    {
        if (g.Id != "wangp" || g.Url.Length == 0) return; Wan.LastUse = DateTime.UtcNow;
        if (Wan.Auto && !await Listening(PortOf(g))) { await Wan.Ensure(PortOf(g), ct); Refresh(); }
    }
    // Stops the WanGP Nimbus started once nothing has used it for a while and its own queue is empty.
    async Task Rest()
    {
        if (!Wan.IdleTooLong || wanBusy > 0) return; var g = Apps.FirstOrDefault(x => x.Id == "wangp"); if (g == null) { Wan.Stop(); return; }
        if (await Queued(g) != 0 || !Wan.IdleTooLong || wanBusy > 0) return; Wan.Stop(); Refresh();
    }
    public async Task<bool> WanWorking() { var g = Apps.FirstOrDefault(x => x.Id == "wangp"); return Wan.Ours && (wanBusy > 0 || Wan.Starting || g != null && await Queued(g) != 0); }
    // How many jobs WanGP has waiting or running; -1 when it doesn't say, which counts as busy.
    async Task<int> Queued(AppGrant g)
    {
        var s = new HttpSession(local, Loopback(g.Url)) { App = "wangp" };
        try
        {
            using var t = new CancellationTokenSource(20_000); JsonObject last = null;
            JsonObject Call(int id, string method, JsonObject p) => new() { ["jsonrpc"] = "2.0", ["id"] = id, ["method"] = method, ["params"] = p };
            await s.Send(Call(1, "initialize", new JsonObject { ["protocolVersion"] = "2025-06-18", ["capabilities"] = new JsonObject(), ["clientInfo"] = new JsonObject { ["name"] = "nimbus", ["version"] = "1" } }), "1", _ => { }, t.Token);
            await s.Send(new JsonObject { ["jsonrpc"] = "2.0", ["method"] = "notifications/initialized" }, null, _ => { }, t.Token);
            await s.Send(Call(2, "tools/call", new JsonObject { ["name"] = "wangp_session", ["arguments"] = new JsonObject { ["action"] = "list_queue", ["arguments"] = new JsonObject() } }), "2", m => { if (m["result"] != null) last = m; }, t.Token);
            var r = last?["result"]?["structuredContent"] ?? JsonNode.Parse((string)last?["result"]?["content"]?[0]?["text"] ?? "null"); r = r?["result"] ?? r;
            return r?["total_count"] is JsonNode n ? (int)n : -1;
        }
        catch { return -1; } finally { s.Close(); }
    }
    static async Task<JsonNode> Gpu()
    {
        try
        {
            var psi = new ProcessStartInfo("nvidia-smi", "--query-gpu=name,memory.total,memory.free --format=csv,noheader,nounits") { RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true };
            using var p = Process.Start(psi); using var t = new CancellationTokenSource(5000);
            string line; try { line = await p.StandardOutput.ReadLineAsync(t.Token); } catch { try { p.Kill(true); } catch { } return null; }
            var c = line?.Split(',').Select(x => x.Trim()).ToArray(); if (c?.Length != 3) return null;
            return new JsonObject { ["name"] = c[0], ["total"] = int.Parse(c[1]), ["free"] = int.Parse(c[2]) };
        }
        catch { return null; } // no NVIDIA card
    }

    // An address on this PC only, whatever the settings file says.
    public static Uri Loopback(string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme is not ("http" or "https") || u.UserInfo.Length > 0 || !(u.Host is "127.0.0.1" or "localhost" or "[::1]" or "::1"))
            throw new Exception("Only an address on this PC works, such as http://127.0.0.1:8000/mcp");
        return u;
    }
    AppGrant Need(string bot, string id)
    {
        var g = Apps.FirstOrDefault(x => x.Id == id) ?? throw new Exception("That app isn't allowed on this PC. Turn it on in Nimbus on the PC: 3D Studio → Settings");
        // One question at a time, so ten calls at once don't open ten windows.
        lock (askLock)
        {
            lock (cfg) if (g.Bots.Contains(bot)) return g;
            var key = bot + "\n" + id; if (once.TryGetValue(key, out var until) && until > DateTime.UtcNow) return g;
            var a = ask(bot, $"wants to work in {g.Name} on this PC", IsCraft(g) ? $"Files in {CraftFolder}" : g.Url.Length > 0 ? g.Url : (g.Command + " " + g.Arguments).Trim(),
                IsCraft(g) ? "It can open, change and make files in that folder. Risky commands still wait for your approval in Nimbus." : "It can change what is open there. Risky scripts still wait for your approval in Nimbus.", new[] { "Always allow", "Allow for 1 hour", "Don't allow" });
            if (a == 0) { lock (cfg) if (!g.Bots.Contains(bot)) g.Bots.Add(bot); save(); }
            else if (a == 1) once[key] = DateTime.UtcNow.AddHours(1);
            else throw new Exception($"The user didn't allow {g.Name}");
            return g;
        }
    }

    public async Task<JsonObject> Run(string id, string bot, string cmd, JsonObject a)
    {
        string S(string k) => a[k]?.ToString() ?? "";
        if (cmd == "job-cancel") { lock (cancelled) { cancelled.Add(S("job")); if (cancelled.Count > 500) cancelled.Clear(); } if (jobs.TryGetValue(S("job"), out var c)) c.Cancel(); return new JsonObject(); }
        if (cmd == "mcp-close") { if (sessions.TryRemove(S("session"), out var old)) old.Close(); return new JsonObject(); }
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(stop.Token); jobs[id] = cts; var wan = S("app") == "wangp"; if (wan) Interlocked.Increment(ref wanBusy);
        try
        {
            lock (cancelled) if (cancelled.Remove(id)) throw new Exception("Stopped");
            if (cmd == "mcp") { var g = Need(bot, S("app")); await Wake(g, cts.Token); return await Mcp(id, g, S("session"), a["message"] as JsonObject ?? throw new Exception("No message"), cts.Token); }
            if (cmd == "app-get") { var g = Need(bot, S("app")); await Wake(g, cts.Token); using var r = await local.GetAsync(OnApp(g, S("path")), HttpCompletionOption.ResponseHeadersRead, cts.Token); await Good(r, g); await Up(S("up"), await r.Content.ReadAsStreamAsync(cts.Token), cts.Token); return new JsonObject(); }
            if (cmd == "app-put")
            {
                var g = Need(bot, S("app")); await Wake(g, cts.Token); using var src = await Down(S("down"), cts.Token);
                using var body = new StreamContent(await src.Content.ReadAsStreamAsync(cts.Token)); body.Headers.ContentLength = src.Content.Headers.ContentLength;
                body.Headers.ContentType = MediaTypeHeaderValue.TryParse(S("type"), out var t) ? t : new MediaTypeHeaderValue("application/octet-stream");
                using var r = await local.PutAsync(OnApp(g, S("path")), body, cts.Token); await Good(r, g); return new JsonObject { ["body"] = await r.Content.ReadAsStringAsync(cts.Token) };
            }
            if (cmd == "convert") return await ToGlb(bot, S("name"), S("down"), S("up"), cts.Token);
            throw new Exception("Unknown command " + cmd);
        }
        catch (OperationCanceledException) { throw new Exception("Stopped"); }
        catch (HttpRequestException e) when (e.InnerException is SocketException) { throw new Exception("The app isn't answering. Open it on the PC and start its MCP server, then try again."); }
        finally { jobs.TryRemove(id, out _); if (wan) { Interlocked.Decrement(ref wanBusy); Wan.LastUse = DateTime.UtcNow; } }
    }
    // A path on the app's own address; anything that would lead elsewhere is refused.
    static Uri OnApp(AppGrant g, string path)
    {
        if (g.Url.Length == 0) throw new Exception(g.Name + " has no web address to send files through");
        var root = Loopback(g.Url); if (!path.StartsWith('/') || path.StartsWith("//") || path.Contains('\\')) throw new Exception("Bad path");
        var u = new Uri(root, path); if (u.GetLeftPart(UriPartial.Authority) != root.GetLeftPart(UriPartial.Authority)) throw new Exception("Bad path"); return u;
    }
    static async Task Good(HttpResponseMessage r, AppGrant g)
    {
        if (r.IsSuccessStatusCode) return; var t = await r.Content.ReadAsStringAsync(); throw new Exception($"{g.Name} answered {(int)r.StatusCode}{(t.Length > 0 ? ": " + t[..Math.Min(300, t.Length)] : "")}");
    }

    // ---------- files to and from Nimbus ----------
    public async Task Up(string ticket, Stream s, CancellationToken ct)
    {
        using var req = nimbusRequest(HttpMethod.Post, "/api/pc/blob/" + Uri.EscapeDataString(ticket)); req.Headers.Add("x-nimbus-upload", "1"); req.Content = new StreamContent(s, 1 << 18); req.Content.Headers.ContentType = new("application/octet-stream");
        using var r = await nimbus.SendAsync(req, ct); if (!r.IsSuccessStatusCode) throw new Exception("Nimbus didn't take the file");
    }
    public async Task<HttpResponseMessage> Down(string ticket, CancellationToken ct)
    {
        using var req = nimbusRequest(HttpMethod.Get, "/api/pc/blob/" + Uri.EscapeDataString(ticket)); var r = await nimbus.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
        if (r.IsSuccessStatusCode) return r; r.Dispose(); throw new Exception("Nimbus didn't send the file");
    }
    async Task Progress(string job, JsonNode message)
    {
        try { using var req = nimbusRequest(HttpMethod.Post, "/api/pc/progress"); req.Content = new StringContent(new JsonObject { ["id"] = job, ["message"] = message.DeepClone() }.ToJsonString(), Encoding.UTF8, "application/json"); using var r = await nimbus.SendAsync(req, stop.Token); } catch { }
    }

    // ---------- MCP ----------
    async Task<JsonObject> Mcp(string job, AppGrant g, string key, JsonObject message, CancellationToken ct)
    {
        if (key.Length == 0) throw new Exception("No session");
        if (Craft.Find(g.Id) is { } craft) { Craft.Check(craft, message, CraftFolder); Directory.CreateDirectory(CraftFolder); }
        var s = sessions.AddOrUpdate(key, _ => New(g), (_, old) => old.Dead || old.App != g.Id ? New(g) : old); s.Used = DateTime.UtcNow;
        foreach (var (k, v) in sessions) if (DateTime.UtcNow - v.Used > TimeSpan.FromHours(2) && sessions.TryRemove(k, out var gone)) gone.Close();
        var replies = new JsonArray(); var want = message["method"] != null && message["id"] is JsonNode n ? n.ToJsonString() : null;
        await s.Send(message, want, m => { if (m["method"] != null) { if (m["id"] == null) _ = Progress(job, m); return; } replies.Add(m.DeepClone()); }, ct);
        return new JsonObject { ["replies"] = replies };
    }
    Session New(AppGrant g) => g.Url.Length > 0 ? new HttpSession(local, Loopback(g.Url)) { App = g.Id } : new StdioSession(g, IsCraft(g) ? CraftFolder : null) { App = g.Id };

    abstract class Session
    {
        public string App; public DateTime Used = DateTime.UtcNow; public volatile bool Dead;
        // Sends one message and hands over what comes back until the answer to `want` arrives.
        public abstract Task Send(JsonObject m, string want, Action<JsonObject> got, CancellationToken ct);
        public abstract void Close();
        // The app asking us something (sampling, forms): Nimbus doesn't offer those.
        protected static JsonObject Refuse(JsonNode id) => new() { ["jsonrpc"] = "2.0", ["id"] = id.DeepClone(), ["error"] = new JsonObject { ["code"] = -32601, ["message"] = "Not supported" } };
        protected static JsonObject Cancel(string want) => new() { ["jsonrpc"] = "2.0", ["method"] = "notifications/cancelled", ["params"] = new JsonObject { ["requestId"] = JsonNode.Parse(want), ["reason"] = "Stopped in Nimbus" } };
    }

    sealed class HttpSession(HttpClient http, Uri url) : Session
    {
        string id, version; JsonObject hello; bool again;
        HttpRequestMessage Req(HttpMethod how, JsonObject m)
        {
            var r = new HttpRequestMessage(how, url); r.Headers.TryAddWithoutValidation("Accept", "application/json, text/event-stream");
            if (id != null) r.Headers.TryAddWithoutValidation("Mcp-Session-Id", id); if (version != null) r.Headers.TryAddWithoutValidation("MCP-Protocol-Version", version);
            if (m != null) r.Content = new StringContent(m.ToJsonString(), new MediaTypeHeaderValue("application/json")); return r;
        }
        async Task Quiet(HttpMethod how, JsonObject m) { try { using var t = new CancellationTokenSource(5000); using var q = Req(how, m); using var r = await http.SendAsync(q, t.Token); } catch { } }
        public override async Task Send(JsonObject m, string want, Action<JsonObject> got, CancellationToken ct)
        {
            using var stopSaying = ct.Register(() => { if (want != null) _ = Quiet(HttpMethod.Post, Cancel(want)); });
            var init = (string)m["method"] == "initialize"; if (init) { id = null; version = null; hello = (JsonObject)m.DeepClone(); }
            using var q = Req(HttpMethod.Post, m); using var r = await http.SendAsync(q, HttpCompletionOption.ResponseHeadersRead, ct);
            if (r.StatusCode == HttpStatusCode.NotFound && id != null && App == "wangp" && hello != null && !again)
            {
                // WanGP was stopped and started again since the last call: say hello again and repeat this one.
                again = true;
                try { var h = (JsonObject)hello.DeepClone(); await Send(h, h["id"].ToJsonString(), _ => { }, ct); await Send(new JsonObject { ["jsonrpc"] = "2.0", ["method"] = "notifications/initialized" }, null, _ => { }, ct); await Send(m, want, got, ct); return; }
                finally { again = false; }
            }
            if (r.StatusCode == HttpStatusCode.NotFound && id != null) { Dead = true; throw new Exception("The app was restarted. Start a new chat turn to connect again."); }
            if (!r.IsSuccessStatusCode) { var t = await r.Content.ReadAsStringAsync(ct); throw new Exception($"The app answered {(int)r.StatusCode}{(t.Length > 0 ? ": " + t[..Math.Min(300, t.Length)] : "")}"); }
            if (r.Headers.TryGetValues("Mcp-Session-Id", out var v)) id = v.First();
            bool done = want == null;
            void Take(string json)
            {
                if (json.Length == 0) return; var node = JsonNode.Parse(json);
                foreach (var one in node is JsonArray arr ? arr.OfType<JsonObject>().ToArray() : new[] { node as JsonObject }) if (one != null)
                {
                    if (one["method"] != null && one["id"] is JsonNode ask) { _ = Quiet(HttpMethod.Post, Refuse(ask)); continue; }
                    if (init && one["result"]?["protocolVersion"] is JsonNode p) version = p.ToString();
                    got(one); if (one["method"] == null && one["id"]?.ToJsonString() == want) done = true;
                }
            }
            if (r.Content.Headers.ContentType?.MediaType != "text/event-stream") { Take((await r.Content.ReadAsStringAsync(ct)).Trim()); return; }
            using var rd = new StreamReader(await r.Content.ReadAsStreamAsync(ct), Encoding.UTF8); var data = new StringBuilder(); string line;
            while (!done && (line = await rd.ReadLineAsync(ct)) != null)
            {
                if (line.StartsWith("data:")) { if (data.Length > 0) data.Append('\n'); data.Append(line.AsSpan(line.StartsWith("data: ") ? 6 : 5)); }
                else if (line.Length == 0 && data.Length > 0) { var j = data.ToString(); data.Clear(); Take(j); }
            }
            if (!done) throw new Exception("The app closed the connection before it answered");
        }
        public override void Close() { if (id != null) _ = Quiet(HttpMethod.Delete, null); }
    }

    sealed class StdioSession : Session
    {
        readonly Process p; readonly SemaphoreSlim write = new(1); readonly StringBuilder errors = new();
        readonly ConcurrentDictionary<string, (Action<JsonObject> got, TaskCompletionSource done)> open = new();
        public StdioSession(AppGrant g, string folder)
        {
            var file = g.Command; var args = folder == null ? g.Arguments : Craft.Fill(g.Arguments, folder);
            // npx and friends are .cmd files on Windows, which only cmd.exe can start.
            if (OperatingSystem.IsWindows() && (file.EndsWith(".cmd", StringComparison.OrdinalIgnoreCase) || file.EndsWith(".bat", StringComparison.OrdinalIgnoreCase) || file is "npx" or "npm")) { args = $"/d /c {file} {args}"; file = "cmd.exe"; }
            var psi = new ProcessStartInfo(file, args) { RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true,
                StandardOutputEncoding = Encoding.UTF8, StandardInputEncoding = new UTF8Encoding(false) };
            if (folder != null) psi.WorkingDirectory = folder; // so a plain file name lands there
            try { p = Process.Start(psi); } catch (Exception e) { throw new Exception($"Couldn't start {g.Command}: {e.Message}"); }
            _ = Task.Run(async () => { string l; while ((l = await p.StandardError.ReadLineAsync()) != null) lock (errors) { errors.AppendLine(l); if (errors.Length > 4000) errors.Remove(0, errors.Length - 4000); } });
            _ = Task.Run(Read);
        }
        async Task Read()
        {
            try
            {
                string line; while ((line = await p.StandardOutput.ReadLineAsync()) != null)
                {
                    JsonObject m; try { m = JsonNode.Parse(line) as JsonObject; } catch { continue; } if (m == null) continue; // some servers print plain text
                    if (m["method"] != null && m["id"] is JsonNode ask) { _ = Write(Refuse(ask)); continue; }
                    if (m["method"] != null) { foreach (var o in open.Values) o.got(m); continue; }
                    if (m["id"] is JsonNode id && open.TryRemove(id.ToJsonString(), out var w)) { w.got(m); w.done.TrySetResult(); }
                }
            }
            catch { }
            Dead = true; await Task.Delay(200); string why; lock (errors) why = errors.ToString().Trim();
            foreach (var o in open.Values) o.done.TrySetException(new Exception("The app's connector stopped" + (why.Length > 0 ? ": " + why[^Math.Min(500, why.Length)..] : "")));
        }
        async Task Write(JsonObject m) { await write.WaitAsync(); try { await p.StandardInput.WriteAsync(m.ToJsonString() + "\n"); await p.StandardInput.FlushAsync(); } catch (IOException) { Dead = true; } finally { write.Release(); } }
        public override async Task Send(JsonObject m, string want, Action<JsonObject> got, CancellationToken ct)
        {
            if (want == null) { await Write(m); return; }
            var done = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously); open[want] = (got, done);
            using var stopSaying = ct.Register(() => { if (open.TryRemove(want, out _)) _ = Write(Cancel(want)); done.TrySetCanceled(); });
            await Write(m); if (Dead) { await Task.Delay(300); done.TrySetException(new Exception("The app's connector stopped")); }
            await done.Task;
        }
        public override void Close() { Dead = true; try { p.Kill(true); } catch { } p.Dispose(); }
    }

    // ---------- .blend and USD to GLB ----------
    // This script is part of the app. Scripts inside the .blend stay off, and the file is opened in a separate Blender.
    const string Export = """
import bpy, sys
src, dst = sys.argv[sys.argv.index('--') + 1:][:2]
if src.lower().endswith('.blend'):
    bpy.ops.wm.open_mainfile(filepath=src, load_ui=False, use_scripts=False)
else:
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    bpy.ops.wm.usd_import(filepath=src)
bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_apply=True)
""";
    async Task<JsonObject> ToGlb(string bot, string name, string down, string up, CancellationToken ct)
    {
        if (!CanConvert) throw new Exception("Choose where Blender is: 3D Studio → Settings");
        var ext = Path.GetExtension(name).ToLowerInvariant(); if (ext is not (".blend" or ".usd" or ".usda" or ".usdc" or ".usdz")) throw new Exception("Only .blend and USD files are converted");
        lock (askLock)
        {
            bool known; lock (cfg) known = cfg.Convert.Contains(bot);
            if (!known)
            {
                var a = ask(bot, "wants to convert a 3D file with Blender", name, "It opens in a separate, hidden Blender with the file's own scripts turned off. Only the converted model is sent back.", new[] { "Always allow", "Just this once", "Don't allow" });
                if (a == 0) { lock (cfg) cfg.Convert.Add(bot); save(); } else if (a != 1) throw new Exception("The user didn't allow it");
            }
        }
        var dir = Directory.CreateTempSubdirectory("nimbus-3d-").FullName;
        try
        {
            string src = Path.Combine(dir, "in" + ext), dst = Path.Combine(dir, "out.glb"), script = Path.Combine(dir, "export.py"); await File.WriteAllTextAsync(script, Export, ct);
            using (var r = await Down(down, ct)) using (var f = File.Create(src)) await r.Content.CopyToAsync(f, ct);
            var psi = new ProcessStartInfo(cfg.Blender) { RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = dir };
            foreach (var x in new[] { "--background", "--factory-startup", "--disable-autoexec", "--python-exit-code", "3", "--python", script, "--", src, dst }) psi.ArgumentList.Add(x);
            using var p = Process.Start(psi); var o = p.StandardOutput.ReadToEndAsync(); var e = p.StandardError.ReadToEndAsync();
            using var limit = CancellationTokenSource.CreateLinkedTokenSource(ct); limit.CancelAfter(TimeSpan.FromMinutes(20));
            try { await p.WaitForExitAsync(limit.Token); } catch (OperationCanceledException) { try { p.Kill(true); } catch { } throw new Exception(ct.IsCancellationRequested ? "Stopped" : "Blender took over 20 minutes and was stopped"); }
            if (p.ExitCode != 0 || !File.Exists(dst)) { var t = ((await e) + "\n" + (await o)).Trim(); throw new Exception("Blender couldn't convert this file" + (t.Length > 0 ? ": " + t[^Math.Min(400, t.Length)..] : "")); }
            using var back = File.OpenRead(dst); await Up(up, back, ct); return new JsonObject();
        }
        finally { try { Directory.Delete(dir, true); } catch { } }
    }
}
