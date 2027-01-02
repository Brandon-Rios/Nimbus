using System.Text.Json;


namespace NimbusDesktop;

// Settings in %APPDATA%\Nimbus\config.json: server address, this PC's link token, and the folders
// and commands you've allowed each bot to use.
public class Config
{
    public string Server { get; set; } = "";
    public string Token { get; set; } = "";
    public ModelLauncher Model { get; set; }
    public bool PcPaused { get; set; }
    public bool AskedLink { get; set; }
    public bool AutoUpdate { get; set; } = true;
    public string AssetShare { get; set; } = ""; // the shared asset folder connected as a drive (AssetDrive.cs)
    public bool Solo { get; set; }          // Nimbus runs on this PC (Solo.cs) instead of a server you connect to
    public string SoloPassword { get; set; } = ""; // the window's sign-in for that local server
    public List<FolderGrant> Folders { get; set; } = new();
    public List<CommandGrant> Commands { get; set; } = new();
    public StudioSettings Studio { get; set; } = new(); // 3D apps bots may use (DesktopSettings.cs)
    public Dictionary<string, int[]> Windows { get; set; } = new(); // where each separate window was: x, y, width, height, maximized (FloatWindow.cs)
    public Dictionary<string, string> Pins { get; set; } = new(); // host -> SHA-256 of its self-signed certificate

    public static readonly string Dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Nimbus");
    static readonly string FilePath = Path.Combine(Dir, "config.json");
    static readonly JsonSerializerOptions Opts = new() { WriteIndented = true };

    public static Config Load()
    {
        try { return JsonSerializer.Deserialize<Config>(File.ReadAllText(FilePath)) ?? new Config(); } catch { return new Config(); }
    }
    public void Save()
    {
        Directory.CreateDirectory(Dir);
        lock (this) File.WriteAllText(FilePath, JsonSerializer.Serialize(this, Opts));
    }
}
// Certificates: a properly valid one is accepted; Nimbus's own self-signed one is remembered the first time
// (like SSH) and must stay the same after that, so a fake server can't stand in for yours (or push an update).
public static class Pins
{
    public static string Fingerprint(System.Security.Cryptography.X509Certificates.X509Certificate cert) =>
        Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(cert.GetRawCertData()));
    // For HttpClient: true = connect. firstUse pins an unknown certificate (the app shows the same one in its window first).
    public static bool Check(Config cfg, Uri uri, System.Security.Cryptography.X509Certificates.X509Certificate cert, System.Net.Security.SslPolicyErrors errors)
    {
        if (uri == null || cert == null) return false;
        if (errors == System.Net.Security.SslPolicyErrors.None) return true;
        if (!new Uri(cfg.Server).Host.Equals(uri.Host, StringComparison.OrdinalIgnoreCase)) return false;
        var fp = Fingerprint(cert);
        lock (cfg.Pins)
        {
            if (cfg.Pins.TryGetValue(uri.Host.ToLowerInvariant(), out var pin)) return pin == fp;
            cfg.Pins[uri.Host.ToLowerInvariant()] = fp;
        }
        cfg.Save();
        return true;
    }
}
public class FolderGrant { public string Bot { get; set; } = ""; public string Path { get; set; } = ""; }
public class CommandGrant { public string Bot { get; set; } = ""; public string Command { get; set; } = ""; }

static class Program
{
    [STAThread]
    static void Main(string[] args)
    {
        if (args.Contains("--service")) { ServerHost.RunService(); return; }
        ApplicationConfiguration.Initialize();
        if (args.Contains("--install-server")) { ServerHost.Install(); return; }
        if (Installer.HandleSetup(args)) return;
        using var single = new Mutex(true, "Nimbus-Desktop-Single", out bool first);
        // After an update or restart the old Nimbus may still be closing. Wait for it instead of giving up.
        if (!first && (args.Contains("--updated") || args.Contains("--restarted")))
            try { first = single.WaitOne(30000); } catch (AbandonedMutexException) { first = true; }
        if (!first)
        {
            // Setup or a newer copy closes the running Nimbus itself instead of asking you to quit it from the tray.
            if (!(args.Contains("--setup") || !Installer.IsInstalledCopy)) { NativeMethods.BringOtherToFront(); return; }
            NativeMethods.CloseOthers();
            try { first = single.WaitOne(15000); } catch (AbandonedMutexException) { first = true; }
            if (!first) { MessageBox.Show("Nimbus is still running. Quit it from the tray, then open Nimbus Setup again."); return; }
        }
        var cfg = Config.Load();
        if ((args.Contains("--setup") || string.IsNullOrWhiteSpace(cfg.Server)) && !Setup.Choose(cfg)) return;
        // An update only swaps Nimbus.exe; the Node and server files next to it come out of the new one.
        if (!Installer.Machine) { var files = Task.Run(Installer.RefreshRuntime); if (cfg.Solo) files.Wait(); }
        if (cfg.Solo)
        {
            if (!Solo.Available) { MessageBox.Show("Nimbus's files are missing from this install. Reinstall Nimbus from nimbus.", "Nimbus", MessageBoxButtons.OK, MessageBoxIcon.Error); return; }
            if (!ClaudeCode.Installed())
            {
                MessageBox.Show("Nimbus's bots run on Claude Code, which isn't on this PC yet. Nimbus will install it now (this needs the internet). Then sign in to Claude from Nimbus's Claude account page.", "Nimbus", MessageBoxButtons.OK, MessageBoxIcon.Information);
                if (!ClaudeCode.InstallAsync().GetAwaiter().GetResult()) MessageBox.Show("Couldn't install Claude Code. Install it from claude.ai/download, then open Nimbus again.", "Nimbus", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
            try { Solo.StartAsync(cfg).GetAwaiter().GetResult(); }
            catch (Exception e) { MessageBox.Show(e.Message, "Nimbus", MessageBoxButtons.OK, MessageBoxIcon.Error); return; }
            AppDomain.CurrentDomain.ProcessExit += (_, _) => Solo.Stop();
        }
        Application.Run(new MainForm(cfg, args.Contains("--minimized")));
        Solo.Stop(); // before the next Nimbus, waiting for this one to end, starts its own
    }
}

static class NativeMethods
{
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
    // Asks other Nimbus windows to close, then ends any that are still running after a few seconds.
    public static void CloseOthers()
    {
        foreach (var p in System.Diagnostics.Process.GetProcessesByName("Nimbus"))
        {
            if (p.Id == Environment.ProcessId) continue;
            try { if (!p.CloseMainWindow() || !p.WaitForExit(5000)) { p.Kill(true); p.WaitForExit(5000); } } catch { }
        }
    }
    public static void BringOtherToFront()
    {
        foreach (var p in System.Diagnostics.Process.GetProcessesByName("Nimbus"))
            if (p.Id != Environment.ProcessId && p.MainWindowHandle != IntPtr.Zero) { ShowWindow(p.MainWindowHandle, 9); SetForegroundWindow(p.MainWindowHandle); }
    }
}

// Small text-input dialog.
static class Prompt
{
    public static string Ask(string title, string text, string value = "")
    {
        using var f = new Form { Text = title, Width = 460, Height = 170, FormBorderStyle = FormBorderStyle.FixedDialog, StartPosition = FormStartPosition.CenterScreen, MinimizeBox = false, MaximizeBox = false, TopMost = true, Icon = MainForm.AppIcon };
        var l = new Label { Left = 12, Top = 12, Width = 420, Height = 36, Text = text };
        var t = new TextBox { Left = 12, Top = 52, Width = 420, Text = value };
        var ok = new Button { Text = "OK", Left = 266, Width = 80, Top = 86, DialogResult = DialogResult.OK };
        var cancel = new Button { Text = "Cancel", Left = 352, Width = 80, Top = 86, DialogResult = DialogResult.Cancel };
        f.Controls.AddRange(new Control[] { l, t, ok, cancel });
        f.AcceptButton = ok; f.CancelButton = cancel;
        return f.ShowDialog() == DialogResult.OK ? t.Text : null;
    }
}
