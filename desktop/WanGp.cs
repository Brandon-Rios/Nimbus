using System.Diagnostics;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace NimbusDesktop;

// WanGP on this PC: starts the copy you installed when it's needed, stops it when idle, lists and downloads its models
// and edits a few of its settings. WanGP isn't part of Nimbus (WanGP Community License 2.0); this only runs your copy.
// No Windows UI in this file, so desktop/bridge-test can run it on Linux.
public sealed class WanGp : IDisposable
{
    readonly StudioSettings cfg; readonly object gate = new();
    Process server, helper; Task starting; bool stopping; readonly StringBuilder log = new();
    string models = "", job = "", jobModel = "", jobError = ""; JsonNode progress;
    public DateTime LastUse = DateTime.UtcNow;
    public TimeSpan StartLimit = TimeSpan.FromMinutes(6);
    public WanGp(StudioSettings cfg) { this.cfg = cfg; }
    public void Dispose() { Stop(); CancelHelper(); }

    // ---------- where it is and how to run it ----------
    // The folder with wgp.py: the one chosen, or "app" inside it (WanGP Manager and Pinokio put it there).
    public static string App(string folder)
    {
        if (string.IsNullOrWhiteSpace(folder)) return null;
        foreach (var d in new[] { folder, Path.Combine(folder, "app") }) if (File.Exists(Path.Combine(d, "wgp.py"))) return Path.GetFullPath(d);
        return null;
    }
    // The folder a path really leads to. WanGP Manager's launcher refuses a folder reached through a link or junction.
    public static string Real(string path)
    {
        if (path == null) return null; path = Path.GetFullPath(path);
        for (var links = 0; links < 40; links++)
        {
            string at = path, rest = "", next = null;
            while (Path.GetDirectoryName(at) is string up)
            {
                string to = null; try { to = new DirectoryInfo(at).ResolveLinkTarget(false)?.FullName; } catch { }
                if (to != null && !to.StartsWith(@"\\?\")) next = Path.Combine(to, rest);
                rest = rest.Length > 0 ? Path.Combine(Path.GetFileName(at), rest) : Path.GetFileName(at); at = up;
            }
            if (next == null) return path; path = Path.GetFullPath(next);
        }
        return path;
    }
    static bool Plain(string path)
    {
        try { for (var at = Path.GetFullPath(path); at != null; at = Path.GetDirectoryName(at)) if (Path.GetDirectoryName(at) != null && Path.Exists(at) && File.GetAttributes(at).HasFlag(FileAttributes.ReparsePoint)) return false; return true; }
        catch { return false; }
    }
    // Can WanGP Manager's launcher start this install? Not once the folder was moved or replaced by a link after installing:
    // its record then names a folder the launcher refuses. WanGP itself still runs from there.
    static bool Launcher(string root)
    {
        var rec = Json(Path.Combine(root, ".manager", "installation.json")); string at = (string)rec?["root"], env = (string)rec?["active"]?["environment"]; if (at == null || env == null) return true;
        return Plain(at) && Plain(Path.Combine(root, "app")) && Plain(Path.Combine(root, env)) && string.Equals(Path.TrimEndingDirectorySeparator(Path.GetFullPath(at)), root, OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal);
    }
    // The graphics card that install was set up for, which its launcher would have picked.
    static JsonNode Chosen(string root)
    {
        if (root == null || (string)Json(Path.Combine(root, ".manager", "installation.json"))?["active"]?["resolution"] is not string hash || !Regex.IsMatch(hash, "^[0-9a-f]{64}$")) return null;
        return Json(Path.Combine(root, ".manager", "resolutions", hash, "resolution.json"))?["selected_device"];
    }
    static void PickCard(ProcessStartInfo psi, string root)
    {
        var card = Chosen(root);
        if ((string)card?["vendor"] == "NVIDIA" && card["id"] != null) psi.Environment["CUDA_VISIBLE_DEVICES"] = card["id"].ToString();
        else if ((string)card?["vendor"] == "AMD" && card["index"] != null) psi.Environment["HIP_VISIBLE_DEVICES"] = card["index"].ToString();
    }
    static string In(string env) => OperatingSystem.IsWindows() ? Path.Combine(env, "Scripts", "python.exe") : Path.Combine(env, "bin", "python");
    static JsonNode Json(string file) { try { return JsonNode.Parse(File.ReadAllText(file)); } catch { return null; } }
    static string Managed(string app) { var root = Path.GetDirectoryName(app); return root != null && File.Exists(Path.Combine(root, ".manager", "installation.json")) ? root : null; }
    // Its own Python environment, from the records its installer keeps. Null: not installed completely.
    public static string Python(string app)
    {
        if (app == null) return null; var tries = new List<string>();
        if (Managed(app) is string root && (string)Json(Path.Combine(root, ".manager", "installation.json"))?["active"]?["environment"] is string e) { var d = Path.Combine(root, e); tries.Add(In(d)); tries.Add(Path.Combine(d, "python.exe")); }
        var envs = Json(Path.Combine(app, "envs.json"));
        if ((string)envs?["active"] is string name && envs["envs"]?[name] is JsonNode env)
        {
            var d = Path.GetFullPath(Path.Combine(app, (string)env["path"] ?? ""));
            tries.Add((string)env["type"] == "conda" && OperatingSystem.IsWindows() ? Path.Combine(d, "python.exe") : In(d));
        }
        foreach (var d in new[] { app, Path.GetDirectoryName(app) ?? app }) foreach (var n in new[] { "env", "venv", ".venv" }) tries.Add(In(Path.Combine(d, n)));
        return tries.FirstOrDefault(File.Exists);
    }
    ProcessStartInfo Run(IEnumerable<string> args)
    {
        var app = Real(App(cfg.WanGp)) ?? throw new Exception("Choose your WanGP folder in 3D Studio → Settings");
        var python = Python(app) ?? throw new Exception("WanGP's Python setup is missing or unfinished. Run its installer again from 3D Studio → Settings.");
        var psi = new ProcessStartInfo(python) { WorkingDirectory = app, UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8 };
        foreach (var a in args) psi.ArgumentList.Add(a);
        // What activating the environment would do: its own programs and libraries come first.
        var bin = Path.GetDirectoryName(python); var dirs = new[] { bin, Path.Combine(bin, "Scripts"), Path.Combine(bin, "Library", "bin") }.Where(Directory.Exists);
        psi.Environment["PATH"] = string.Join(Path.PathSeparator, dirs) + Path.PathSeparator + Environment.GetEnvironmentVariable("PATH");
        psi.Environment["PYTHONUNBUFFERED"] = "1"; psi.Environment["PYTHONIOENCODING"] = "utf-8"; psi.Environment["PYTHONUTF8"] = "1"; return psi;
    }

    // ---------- the server ----------
    public bool Ready => Python(App(cfg.WanGp)) != null;
    public bool Auto => cfg.WanGpAuto && Ready;
    public bool Ours { get { lock (gate) return server is { HasExited: false }; } }
    public bool Starting { get { lock (gate) return starting is { IsCompleted: false }; } }
    public string Log { get { lock (log) return log.ToString().Trim(); } }
    void Note(string line) { if (line == null) return; lock (log) { log.AppendLine(line); if (log.Length > 6000) log.Remove(0, log.Length - 6000); } }

    // Starts WanGP once however many ask, and waits until it answers. Whoever stops waiting doesn't stop the start.
    public Task Ensure(int port, CancellationToken ct)
    {
        lock (gate) { if (starting == null || starting.IsCompleted) starting = Task.Run(() => Start(port)); return starting.WaitAsync(ct); }
    }
    async Task Start(int port)
    {
        LastUse = DateTime.UtcNow; if (await StudioBridge.Listening(port)) return;
        Process p;
        lock (gate)
        {
            if (server is { HasExited: false }) p = server;
            else
            {
                lock (log) log.Clear(); stopping = false;
                var serve = new[] { "--mcp", "--mcp-transport", "streamable-http", "--mcp-host", "127.0.0.1", "--mcp-port", port.ToString() }; var app = Real(App(cfg.WanGp));
                // WanGP Manager installs start through its own launcher, which picks the graphics card it was set up for.
                var root = app == null ? null : Managed(app); var launcher = root != null && Launcher(root);
                var psi = Run((launcher ? new[] { "-m", "installation", "launch", "--installation", root, "--" } : new[] { "-u", "wgp.py" }).Concat(serve));
                if (root != null && !launcher) PickCard(psi, root);
                p = Process.Start(psi);
                p.OutputDataReceived += (_, e) => Note(e.Data); p.ErrorDataReceived += (_, e) => Note(e.Data); p.BeginOutputReadLine(); p.BeginErrorReadLine(); server = p;
            }
        }
        var until = DateTime.UtcNow + StartLimit;
        while (!await StudioBridge.Listening(port))
        {
            if (p.HasExited) { await Task.Delay(300); var t = Log; throw new Exception(stopping ? "WanGP was stopped while it was starting" : "WanGP closed while it was starting" + (t.Length > 0 ? ": " + t[^Math.Min(500, t.Length)..] : "")); }
            if (DateTime.UtcNow > until) { Stop(); throw new Exception($"WanGP didn't answer within {StartLimit.TotalMinutes:0} minutes, so Nimbus stopped it"); }
            await Task.Delay(500);
        }
        LastUse = DateTime.UtcNow;
    }
    public void Stop() { Process p; lock (gate) { p = server; server = null; stopping = true; } End(p); }
    static void End(Process p) { if (p == null) return; try { if (!p.HasExited) p.Kill(true); } catch { } }
    public bool IdleTooLong => Ours && !Starting && cfg.WanGpIdle > 0 && DateTime.UtcNow - LastUse > TimeSpan.FromMinutes(cfg.WanGpIdle);

    // ---------- models ----------
    // Runs in WanGP's own Python and uses its own code to list and download, so files land where WanGP looks for them.
    const string Script = """
import json, os, sys
mode, model = sys.argv[1], (sys.argv[2:] or [''])[0]
out, sys.stdout = sys.stdout, sys.stderr
def say(**o): out.write('NIMBUS ' + json.dumps(o) + '\n'); out.flush()
root = os.getcwd(); sys.path.insert(0, root); sys.argv = ['wgp.py']
from shared.api import init
s = init(root=root, console_output=False); s.ensure_ready(); w = sys.modules['wgp']
# The same files, in the same precision, that WanGP picks when it loads this model.
def parts(model):
    d = w.get_model_def(model)
    if d is None: return None, [], None
    tq, eq = w.compute_quantization({}); policy = w.transformer_dtype_policy; base = w.get_base_model_type(model)
    resolve = getattr(w.model_types_handlers[base], 'resolve_runtime_model_def', None)
    if resolve: d = resolve(d, dict(w.server_config, transformer_quantization=tq, text_encoder_quantization=eq, mixed_precision=w.server_config.get('mixed_precision', '0'), vae_precision='16'))
    files = [(w.get_model_filename(model_type=model, quantization=tq, dtype_policy=policy, model_def=d), 0, 1)]
    if 'URLs2' in d: files.append((w.get_model_filename(model_type=model, quantization=tq, dtype_policy=policy, submodel_no=2, model_def=d), 0, 2))
    dtype = w.get_transformer_dtype(model, policy)
    for m in w.get_model_recursive_prop(model, 'modules', return_list=True, model_def=d):
        if isinstance(m, str): m = w.get_model_recursive_prop(m, 'modules', sub_prop_name='_list', return_list=True)
        if isinstance(m, dict): files += [(w.get_model_filename(model, tq, dtype, URLs=m[k]), 1, n) for k, n in (('URLs', 1), ('URLs2', 2))]
        else: files.append((w.get_model_filename(model, tq, dtype, module_type=m), 1, 0))
    urls = w.get_model_recursive_prop(model, 'text_encoder_URLs', return_list=True, model_def=d)
    text = w.get_model_filename(model_type=model, quantization=eq, dtype_policy=policy, URLs=urls) if urls else None
    return d, [f for f in files if f[0]], text
# How large each model's files are: the ones you have from the disk, the others from the listing of the site they come from.
def measure(rows):
    import re, time, urllib.parse, urllib.request
    from concurrent.futures import ThreadPoolExecutor
    try: from shared.utils import files_locator as fl
    except ImportError: fl = None
    web = re.compile(r'https://huggingface\.co/([\w.-]+/[\w.-]+)/(?:resolve|blob)/([\w.-]+)/([^?|]+)'); end = time.time() + 45
    def local(name, folder=None):
        try: p = fl.get_local_model_filename(name, extra_paths=folder); return os.path.getsize(p) if p and os.path.isfile(p) else 0
        except Exception: return 0
    def tree(key):
        sizes, url = {}, 'https://huggingface.co/api/models/%s/tree/%s?recursive=true' % key
        try:
            while url and url.startswith('https://huggingface.co/') and time.time() < end:
                with urllib.request.urlopen(url, timeout=8) as r:
                    for f in json.load(r): sizes[f['path']] = f.get('size') or 0
                    n = re.search(r'<([^>]+)>; rel="next"', r.headers.get('Link') or ''); url = n and n[1]
        except Exception: pass
        return key, sizes
    found = {}
    for row in rows:
        try:
            d, files, text = parts(row['id'])
            found[row['id']] = [(k, sub, n, local(n)) for n, k, sub in files] + ([(2, 0, text, local(text, d.get('text_encoder_folder')))] if text else [])
        except Exception: pass
    keys = {m.group(1, 2) for fs in found.values() for f in fs if not f[3] for m in [web.match(f[2])] if m}
    with ThreadPoolExecutor(6) as pool: trees = dict(pool.map(tree, sorted(keys)))
    for row in rows:
        main, extra, texts, get, known = [], 0, 0, 0, bool(found.get(row['id']))
        for kind, sub, name, have in found.get(row['id']) or []:
            m = web.match(name); n = have or (m and trees.get(m.group(1, 2), {}).get(urllib.parse.unquote(m[3]))) or 0
            if not n: known = False
            if not have: get += n
            if kind == 0: main.append(n)
            elif kind == 1: extra += n
            else: texts += n
        # Two-part models load one part at a time, and the text encoder leaves before the main part comes in.
        if known: row['big'] = max(max(main or [0]) + extra, texts); row['get'] = get
if mode == 'list':
    rows = [{'id': m['model_type'], 'name': m.get('name') or m['model_type'], 'family': str(m.get('family_label') or m.get('family') or ''), 'makes': m.get('main_output') or [], 'status': m['availability']['status']} for m in s.list_model_metadata(include_availability=True)]
    say(models=rows); measure(rows); say(models=rows)
    sys.exit(0)
d, files, text = parts(model)
if d is None: raise SystemExit('WanGP does not know this model')
def progress(p):
    if p: say(file=os.path.basename(str(p.get('filename') or '')), done=p.get('completed'), total=p.get('total'))
gen = {'download_progress_callback': progress}
for name, kind, sub in files or [('', 0, -1)]: w.download_models(name, model, kind, sub, model_def=d, gen=gen)
if text: w.download_models(text, model, 2, -1, force_path=d.get('text_encoder_folder'), model_def=d, gen=gen)
say(status=s.get_model_availability(model)['status'])
""";
    static string Cache => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Nimbus", "wangp-models.json");
    public void CancelHelper() { Process p; lock (gate) { p = helper; if (job.Length > 0) jobError = "Cancelled"; } End(p); }
    public void ListModels() => Help("list", "");
    public void Download(string model) { if (!Regex.IsMatch(model ?? "", @"^[A-Za-z0-9][\w.+-]{0,119}$")) throw new Exception("Unknown model"); Help("download", model); }
    void Help(string what, string model)
    {
        lock (gate)
        {
            if (job.Length > 0) throw new Exception(job == "list" ? "WanGP's models are being checked. Try again in a moment." : "Another model is downloading. Wait for it or cancel it.");
            var psi = Run(new[] { "-u", "-c", Script, what, model }); job = what; jobModel = model; jobError = ""; progress = null;
            try { helper = Process.Start(psi); } catch { job = ""; throw; }
            var p = helper; _ = Task.Run(() => Follow(p, what, model));
        }
    }
    async Task Follow(Process p, string what, string model)
    {
        string err = "", status = null; var tail = new StringBuilder();
        try
        {
            var errors = Task.Run(async () => { string l; while ((l = await p.StandardError.ReadLineAsync()) != null) lock (tail) { tail.AppendLine(l); if (tail.Length > 3000) tail.Remove(0, tail.Length - 3000); } });
            string line; while ((line = await p.StandardOutput.ReadLineAsync()) != null)
            {
                if (!line.StartsWith("NIMBUS ")) continue; JsonNode o; try { o = JsonNode.Parse(line[7..]); } catch { continue; }
                if (o["models"] is JsonArray a) { lock (gate) models = a.ToJsonString(); Keep(); }
                else if (o["status"] != null) status = (string)o["status"]; else lock (gate) progress = o;
            }
            await p.WaitForExitAsync(); await errors;
            string t; lock (tail) t = tail.ToString().Trim();
            if (p.ExitCode != 0) err = "WanGP reported a problem: " + (t.Length > 0 ? t.Split('\n').Last().Trim() : "exit code " + p.ExitCode);
            else if (what == "download")
            {
                lock (gate) if (Models() is JsonArray all) { foreach (var m in all) if ((string)m["id"] == model) m["status"] = status; models = all.ToJsonString(); }
                Keep(); if (status != "available") err = "The download ended, but WanGP says some files are still missing. It fetches the rest the first time you use the model.";
            }
        }
        catch (Exception e) { err = e.Message; }
        lock (gate) { if (jobError != "Cancelled") jobError = err; job = ""; progress = null; helper = null; }
    }
    JsonArray Models() { if (models.Length == 0) try { models = File.ReadAllText(Cache); } catch { models = "[]"; } try { return JsonNode.Parse(models) as JsonArray; } catch { return new JsonArray(); } }
    void Keep() { try { Directory.CreateDirectory(Path.GetDirectoryName(Cache)); string t; lock (gate) t = models; File.WriteAllText(Cache, t); } catch { } }

    // ---------- settings ----------
    // Only these keys, and only these values (from WanGP's own Configuration page), can be changed from Nimbus.
    record Opt(string Key, string Label, string Default, (string Value, string Text)[] Choices);
    static readonly (string, string)[] Memory = { ("0", "0 · Automatic"), ("1", "1 · Lots of RAM and VRAM"), ("2", "2 · Lots of RAM, little VRAM"), ("3", "3 · Little RAM, lots of VRAM"), ("3.5", "3+ · Very little RAM, lots of VRAM"), ("4", "4 · Little RAM and VRAM"), ("4.5", "4+ · Saves up to 1 GB more VRAM"), ("5", "5 · Very little RAM (fail safe)") };
    static readonly Opt[] Options =
    {
        new("video_profile", "Memory use for video", "4", Memory), new("image_profile", "Memory use for pictures", "4", Memory),
        new("transformer_quantization", "Model precision", "\"int8\"", new[] { ("\"int8\"", "8-bit"), ("\"fp8\"", "8-bit float"), ("\"bf16\"", "16-bit (largest files)") }),
        new("text_encoder_quantization", "Text encoder precision", "\"int8\"", new[] { ("\"int8\"", "8-bit (less RAM)"), ("\"bf16\"", "16-bit (more RAM, better quality)") }),
        new("enable_4k_resolutions", "3K and 4K sizes for all models", "0", new[] { ("0", "Off"), ("1", "On") }),
        new("keep_models_loaded", "Keep models in video memory between jobs", "false", new[] { ("false", "Off"), ("true", "On (experimental)") }),
    };
    JsonObject Settings(string app) => File.Exists(Path.Combine(app, "wgp_config.json")) ? Json(Path.Combine(app, "wgp_config.json")) as JsonObject : null;
    public void Set(string key, string value)
    {
        var o = Options.FirstOrDefault(x => x.Key == key); if (o == null || !o.Choices.Any(c => c.Value == value)) throw new Exception("That isn't a WanGP setting Nimbus can change");
        Write(new() { [key] = value });
    }
    // The values that suit this PC, all at once.
    public void Tune()
    {
        var best = Pc.Best(Mine()); if (best.Count == 0) throw new Exception("Nimbus couldn't read this PC's graphics card, so it has nothing to recommend");
        Write(best);
    }
    void Write(Dictionary<string, string> values)
    {
        var app = App(cfg.WanGp) ?? throw new Exception("Choose your WanGP folder first");
        var s = Settings(app) ?? throw new Exception("WanGP has no readable settings file yet. Start WanGP once, then try again.");
        var file = Path.Combine(app, "wgp_config.json"); foreach (var (k, v) in values) s[k] = JsonNode.Parse(v);
        File.Copy(file, file + ".nimbus-backup", true); File.WriteAllText(file + ".nimbus-new", s.ToJsonString(new JsonSerializerOptions { WriteIndented = true })); File.Move(file + ".nimbus-new", file, true);
    }

    // ---------- how it suits this PC ----------
    Hardware pc; Task reading;
    Hardware Pc => pc ?? new Hardware();
    public void ReadPc() { lock (gate) if (reading is not { IsCompleted: false }) reading = Task.Run(() => { pc = Hardware.Read(); }); }
    Card Mine() { var app = Real(App(cfg.WanGp)); return Pc.Pick((string)Chosen(app == null ? null : Managed(app))?["id"]); }
    static double Free(string app) { try { return app == null ? -1 : new DriveInfo(OperatingSystem.IsWindows() ? Path.GetPathRoot(app) : app).AvailableFreeSpace; } catch { return -1; } }
    JsonArray Rated(Card card, double free)
    {
        var all = Models();
        foreach (var m in all.OfType<JsonObject>())
        {
            var (fit, why) = Pc.Rate(card, (double?)m["big"] ?? 0); if (fit.Length > 0) { m["fit"] = fit; m["why"] = why; }
            if (free >= 0 && (string)m["status"] != "available" && (double?)m["get"] > free) m["full"] = true;
        }
        return all;
    }

    public JsonObject State()
    {
        var app = App(cfg.WanGp); var s = app == null ? null : Settings(app);
        if (pc == null) ReadPc(); var card = Mine(); var free = Free(Real(app)); var best = Pc.Best(card);
        string Now(Opt o) => s[o.Key]?.ToJsonString() ?? o.Default;
        lock (gate) return new JsonObject
        {
            ["folder"] = cfg.WanGp, ["found"] = app != null, ["ready"] = Python(app) != null, ["auto"] = cfg.WanGpAuto, ["idle"] = cfg.WanGpIdle, ["ours"] = Ours, ["starting"] = Starting,
            ["error"] = starting is { IsFaulted: true } && !stopping ? starting.Exception.InnerException.Message : "",
            ["job"] = job, ["jobModel"] = jobModel, ["jobError"] = jobError, ["progress"] = progress?.DeepClone(), ["models"] = app == null ? new JsonArray() : Rated(card, free), ["pc"] = pc == null ? null : Pc.Json(card, free),
            ["tune"] = s != null && Options.Any(o => best.TryGetValue(o.Key, out var b) && b != Now(o)),
            ["settings"] = s == null ? null : new JsonArray(Options.Select(o => (JsonNode)new JsonObject { ["key"] = o.Key, ["label"] = o.Label, ["value"] = Now(o), ["best"] = best.GetValueOrDefault(o.Key, ""), ["strain"] = Pc.Strain(card, o.Key, Now(o)), ["choices"] = new JsonArray(o.Choices.Select(c => (JsonNode)new JsonArray(c.Value, c.Text, Pc.Strain(card, o.Key, c.Value).Length > 0)).ToArray()) }).ToArray()),
        };
    }
}
