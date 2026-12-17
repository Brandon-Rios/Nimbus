using System.Diagnostics;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace NimbusDesktop;

// Solo mode: Nimbus runs on this PC. The bundled Node runs the server on localhost only, and the window signs in
// with a password this app made (kept in %APPDATA%\Nimbus\config.json), so nobody needs a server or an account.
public static class Solo
{
    public const int Port = 8797;
    public static readonly string Url = $"http://127.0.0.1:{Port}";
    static Process proc;
    static bool stopping;
    static int restarts;
    static DateTime started;

    public static string DataDir => Path.Combine(Config.Dir, "data");
    static string NodeExe => Path.Combine(Installer.InstallDir, "node", "node.exe");
    static string ServerJs => Path.Combine(Installer.InstallDir, "server", "server.js");
    public static bool Available => File.Exists(NodeExe) && File.Exists(ServerJs);

    static void EnsurePassword(Config cfg)
    {
        if (!string.IsNullOrEmpty(cfg.SoloPassword)) return;
        cfg.SoloPassword = Convert.ToHexString(System.Security.Cryptography.RandomNumberGenerator.GetBytes(24));
        cfg.Save();
    }

    // Starts the server and waits until it answers. The server exits with code 0 when it restarts itself
    // (after an update or a restart request), so it is started again; a crash is retried up to 5 times in a row.
    public static async Task StartAsync(Config cfg)
    {
        EnsurePassword(cfg);
        Directory.CreateDirectory(DataDir);
        stopping = false;
        proc = Launch(cfg);
        proc.Exited += async (_, _) =>
        {
            if (DateTime.Now - started > TimeSpan.FromMinutes(1)) restarts = 0; // a long run resets the crash count
            if (stopping || restarts++ >= 5) return;
            await Task.Delay(2000);
            if (!stopping) proc = Launch(cfg);
        };
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(2) };
        for (int i = 0; i < 60; i++)
        {
            try { await http.GetAsync(Url + "/"); return; } catch { await Task.Delay(500); }
        }
        throw new InvalidOperationException("Nimbus didn't start on this PC. Try again, or restart the PC.");
    }

    static Process Launch(Config cfg)
    {
        var psi = new ProcessStartInfo(NodeExe) { WorkingDirectory = Path.GetDirectoryName(ServerJs), UseShellExecute = false, CreateNoWindow = true };
        psi.ArgumentList.Add("--no-warnings");
        psi.ArgumentList.Add(ServerJs);
        psi.Environment["PORT"] = Port.ToString();
        psi.Environment["NIMBUS_DESKTOP_PORT"] = "0";
        psi.Environment["NIMBUS_CLAUDE_PROXY_PORT"] = "0";
        psi.Environment["NIMBUS_HOST"] = "127.0.0.1";
        psi.Environment["NIMBUS_HTTPS_PORT"] = "0";
        psi.Environment["NIMBUS_DATA"] = DataDir;
        psi.Environment["NIMBUS_PASSWORD"] = cfg.SoloPassword;
        psi.Environment["NIMBUS_SELF_RESTART"] = "1";
        psi.Environment["NIMBUS_TRUSTED_PROXIES"] = "";
        var p = Process.Start(psi);
        p.EnableRaisingEvents = true;
        started = DateTime.Now;
        return p;
    }

    // Signs in once with the app's own password and returns the session cookie for the window.
    public static async Task<string> SessionCookieAsync(Config cfg)
    {
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
        var body = new StringContent(JsonSerializer.Serialize(new { password = cfg.SoloPassword }), Encoding.UTF8, "application/json");
        var r = await http.PostAsync(Url + "/api/login", body);
        if (!r.Headers.TryGetValues("Set-Cookie", out var cookies)) return null;
        foreach (var c in cookies)
        {
            var m = Regex.Match(c, @"nimbus_session=([^;]+)");
            if (m.Success) return m.Groups[1].Value;
        }
        return null;
    }

    public static void Stop()
    {
        stopping = true;
        try { if (proc != null && !proc.HasExited) proc.Kill(true); } catch { }
    }
}
