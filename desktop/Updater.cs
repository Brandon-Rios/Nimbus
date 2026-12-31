using System.Diagnostics;
using System.Security.Cryptography;
using System.Text.Json.Nodes;

namespace NimbusDesktop;

// Updates the app from your Nimbus server (/api/desktop/version and /download), with no setup program to run.
// The new Nimbus.exe is checked against the server's sha256 and kept next to the current one until Nimbus closes. Then it's
// swapped in: Windows lets a running exe be renamed, so the current one becomes Nimbus.old.exe (deleted next start).
// That needs an install in your own account. A copy for everyone (Program Files) can't be changed without administrator
// approval, so its next update offers to move it (Installer.UpdateShared).
// No Windows UI in this file, so desktop/bridge-test can run it on Linux.
public class Updater
{
    readonly Config cfg;
    readonly HttpClient http;
    readonly Func<Task<string>> cookie;
    public string Latest { get; private set; } = "";
    // What the settings page shows: "", checking, downloading, ready, current, available or error.
    public string Phase { get; private set; } = ""; public int Percent { get; private set; } public string Error { get; private set; } = ""; public DateTime? Checked { get; private set; }
    public bool Ready => ready != null;
    string placed; // put in place, but this older one is still running because the new one didn't open
    string setup, ready; // a downloaded update: the setup file, or the version waiting next to Nimbus.exe
    public static string Current
    {
        get { var v = typeof(Updater).Assembly.GetName().Version; return $"{v.Major}.{v.Minor}.{v.Build}"; }
    }

    public Updater(Config cfg, Func<Task<string>> cookie)
    {
        this.cfg = cfg; this.cookie = cookie;
        var h = new HttpClientHandler { ServerCertificateCustomValidationCallback = (req, cert, _, errors) => Pins.Check(cfg, req.RequestUri, cert, errors) };
        http = new HttpClient(h) { Timeout = TimeSpan.FromMinutes(10) };
        try { foreach (var f in Directory.GetFiles(Installer.InstallDir, "Nimbus.old*.exe").Append(Installer.InstalledExe + ".new")) try { File.Delete(f); } catch { } } catch { }
        // Setup files earlier updates left behind.
        try { foreach (var d in Directory.GetDirectories(Path.GetTempPath(), "Nimbus-*")) try { var f = Directory.GetFileSystemEntries(d); if (f.Length == 1 && Path.GetFileName(f[0]).StartsWith("NimbusSetup-")) { File.Delete(f[0]); Directory.Delete(d); } } catch { } } catch { }
    }

    static bool Newer(string a, string b) => Version.TryParse(a, out var x) && Version.TryParse(b, out var y) && x > y;

    // Asks the server for a newer version than the one running (or already waiting), and downloads it when get is true.
    // Returns true when a new download is ready. A failure is kept in Error for the page.
    public async Task<bool> Check(bool get)
    {
        if (Phase is "checking" or "downloading") return false;
        Phase = "checking"; Error = ""; Percent = 0;
        try
        {
            var info = JsonNode.Parse(await http.GetStringAsync(cfg.Server + "/api/desktop/version"));
            Latest = (string)info?["version"] ?? ""; Checked = DateTime.UtcNow;
            if (placed != null && ready == null && !Newer(Latest, placed)) { Phase = "error"; Error = Reopen; return false; }
            if (!Newer(Latest, ready ?? Current)) { Phase = ready != null ? "ready" : "current"; return false; }
            if (!get) { Phase = "available"; return false; }
            Phase = "downloading"; await Download(info); Phase = "ready"; return true;
        }
        catch (Exception e) { Error = e is OperationCanceledException ? "The download took too long. Try again." : e is HttpRequestException { StatusCode: System.Net.HttpStatusCode.NotFound } ? "This Nimbus server has no Windows app to offer." : e.Message; Phase = ready != null ? "ready" : "error"; return false; }
    }

    async Task Download(JsonNode info)
    {
        if (!Installer.IsInstalledCopy) throw new Exception("Run the installed Nimbus (Start menu) to update it.");
        using var req = new HttpRequestMessage(HttpMethod.Get, cfg.Server + "/api/desktop/download");
        if (!string.IsNullOrEmpty(cfg.Token)) req.Headers.Add("x-nimbus-pc", cfg.Token);
        else { var c = await cookie(); if (!string.IsNullOrEmpty(c)) req.Headers.Add("Cookie", c); }
        using var limit = new CancellationTokenSource(TimeSpan.FromMinutes(30));
        using var r = await http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, limit.Token);
        if (r.StatusCode == System.Net.HttpStatusCode.Unauthorized) throw new Exception("Sign in to Nimbus first.");
        r.EnsureSuccessStatusCode();
        var to = Installer.Machine ? Path.Combine(Directory.CreateTempSubdirectory("Nimbus-").FullName, $"NimbusSetup-{Version.Parse(Latest)}.exe") : Installer.InstalledExe + ".new";
        var total = r.Content.Headers.ContentLength ?? (long?)info["size"] ?? 0; long done = 0;
        ready = setup = null; // a newer one replaces the download that was waiting
        try
        {
            using var sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            await using (var from = await r.Content.ReadAsStreamAsync(limit.Token)) await using (var file = File.Create(to))
            {
                var part = new byte[1 << 17]; int n;
                while ((n = await from.ReadAsync(part, limit.Token)) > 0) { sha.AppendData(part, 0, n); await file.WriteAsync(part.AsMemory(0, n), limit.Token); done += n; if (total > 0) Percent = (int)Math.Min(100, done * 100 / total); }
            }
            if (Convert.ToHexString(sha.GetHashAndReset()).ToLowerInvariant() != (string)info["sha256"]) throw new Exception("The download didn't match what the server announced. Try again.");
        }
        catch { try { File.Delete(to); } catch { } throw; }
        if (Installer.Machine) setup = to;
        ready = Latest;
    }

    // Call right before closing. For everyone on this PC: hands over to the new copy, which also opens Nimbus again.
    public void ApplyShared(bool minimized)
    {
        var start = new ProcessStartInfo(setup) { UseShellExecute = true };
        foreach (var a in new[] { "--update", Installer.InstallDir, Environment.ProcessId.ToString() }) start.ArgumentList.Add(a);
        if (minimized) start.ArgumentList.Add("--minimized");
        Process.Start(start); ready = null;
    }
    // Putting it in place didn't work: forget the download, so it isn't tried again every minute.
    public void Failed(string why) { ready = setup = null; Phase = "error"; Error = placed != null ? $"{Reopen} ({why})" : why; }
    string Reopen => $"Nimbus {placed} is installed, but Windows didn't open it. Quit Nimbus from the tray, then open it again.";
    // Swaps the waiting version in. False when there is none, or in a copy for everyone.
    public bool Apply()
    {
        if (ready == null || Installer.Machine) return false;
        var exe = Installer.InstalledExe; var old = Path.Combine(Installer.InstallDir, "Nimbus.old.exe");
        // Still running from an earlier swap whose new version didn't open: Windows won't delete it, so use another name.
        try { File.Delete(old); } catch { }
        if (Path.Exists(old)) old = Path.Combine(Installer.InstallDir, $"Nimbus.old-{Guid.NewGuid():N}.exe");
        File.Move(exe, old);
        try { File.Move(exe + ".new", exe); } catch { File.Move(old, exe); throw; }
        Installer.UpdateVersion(ready); placed = ready; ready = null; return true;
    }

    // Starts Nimbus again. The new one waits for this one to exit (--updated or --restarted, see Program.cs).
    public static void Restart(bool minimized, bool updated = true)
    {
        var start = new ProcessStartInfo(Installer.InstalledExe) { UseShellExecute = false, WorkingDirectory = Installer.InstallDir };
        start.ArgumentList.Add(updated ? "--updated" : "--restarted"); if (minimized) start.ArgumentList.Add("--minimized");
        Process.Start(start);
    }

    public JsonObject State() => new()
    {
        ["phase"] = Phase, ["percent"] = Percent, ["error"] = Error, ["checked"] = Checked is DateTime t ? new DateTimeOffset(t).ToUnixTimeSeconds() : 0, ["shared"] = Installer.Machine,
    };
}
