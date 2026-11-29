using System.Diagnostics;
using System.Security.Cryptography;
using System.Text.Json.Nodes;

namespace NimbusDesktop;

// Updates the app from your Nimbus server (/api/desktop/version and /download), no installer to run.
// The new Nimbus.exe is checked against the server's sha256, then swapped in: Windows lets a running exe
// be renamed, so the current one becomes Nimbus.old.exe (deleted next start) and the app restarts.
public class Updater
{
    readonly Config cfg;
    readonly HttpClient http;
    readonly Func<Task<string>> cookie;
    public string Latest { get; private set; }
    public static string Current
    {
        get { var v = typeof(Updater).Assembly.GetName().Version; return $"{v.Major}.{v.Minor}.{v.Build}"; }
    }

    public Updater(Config cfg, Func<Task<string>> cookie)
    {
        this.cfg = cfg; this.cookie = cookie;
        var h = new HttpClientHandler { ServerCertificateCustomValidationCallback = (req, cert, _, errors) => Pins.Check(cfg, req.RequestUri, cert, errors) };
        http = new HttpClient(h) { Timeout = TimeSpan.FromMinutes(10) };
        try { File.Delete(Path.Combine(Installer.InstallDir, "Nimbus.old.exe")); } catch { }
    }

    static bool Newer(string a, string b) => Version.TryParse(a, out var x) && Version.TryParse(b, out var y) && x > y;

    // Returns the newer version on the server, or null when up to date.
    public async Task<JsonNode> Check()
    {
        var j = JsonNode.Parse(await http.GetStringAsync(cfg.Server + "/api/desktop/version"));
        Latest = (string)j?["version"];
        return Newer(Latest, Current) ? j : null;
    }

    // Downloads, verifies and swaps in the new version; the caller restarts the app.
    public async Task Install(JsonNode info)
    {
        if (!Installer.IsInstalledCopy) throw new Exception("Run the installed Nimbus (Start menu) to update it.");
        using var req = new HttpRequestMessage(HttpMethod.Get, cfg.Server + "/api/desktop/download");
        var c = await cookie(); if (!string.IsNullOrEmpty(c)) req.Headers.Add("Cookie", c);
        using var r = await http.SendAsync(req);
        if (r.StatusCode == System.Net.HttpStatusCode.Unauthorized) throw new Exception("Sign in to Nimbus first.");
        r.EnsureSuccessStatusCode();
        var bytes = await r.Content.ReadAsByteArrayAsync();
        var sha = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
        if (sha != (string)info["sha256"]) throw new Exception("The download didn't match (try again).");
        var exe = Installer.InstalledExe;
        var next = exe + ".new"; var old = Path.Combine(Installer.InstallDir, "Nimbus.old.exe");
        await File.WriteAllBytesAsync(next, bytes);
        try { File.Delete(old); } catch { }
        File.Move(exe, old);
        File.Move(next, exe);
        Installer.UpdateVersion((string)info["version"]);
    }

    // Starts the new version once this one has exited (it holds the single-instance lock until then).
    public static void Restart(bool minimized)
    {
        var args = "--updated" + (minimized ? " --minimized" : "");
        Process.Start(new ProcessStartInfo("cmd.exe", $"/c ping 127.0.0.1 -n 3 > nul & start \"\" \"{Installer.InstalledExe}\" {args}") { CreateNoWindow = true, UseShellExecute = false });
    }
}
