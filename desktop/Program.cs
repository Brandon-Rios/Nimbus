using System.Text.Json;
using System.Text.Json.Nodes;

namespace NimbusDesktop;

// Settings in %APPDATA%\Nimbus\config.json: the server address and the app's own settings.
public class Config
{
    public string Server { get; set; } = "";
    public bool AutoUpdate { get; set; } = true;
    public bool Solo { get; set; }          // Nimbus runs on this PC (Solo.cs) instead of a server you connect to
    public string SoloPassword { get; set; } = ""; // the window's sign-in for that local server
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

static class Program
{
    [STAThread]
    static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        if (args.Contains("--uninstall")) { Installer.Uninstall(); return; }
        if (Installer.InstallIfNeeded()) return;
        using var single = new Mutex(true, "Nimbus-Desktop-Single", out bool first);
        if (!first) { NativeMethods.BringOtherToFront(); return; }
        var cfg = Config.Load();
        if (string.IsNullOrWhiteSpace(cfg.Server))
        {
            var choice = MessageBox.Show("Run Nimbus on this PC?\n\nYes: Nimbus runs here, with its bots, chats and files on this PC. No server needed.\nNo: connect to a Nimbus server you already run.", "Welcome to Nimbus", MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question);
            if (choice == DialogResult.Cancel) return;
            if (choice == DialogResult.Yes) { cfg.Solo = true; cfg.Server = Solo.Url; cfg.Save(); }
        }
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
        else if (string.IsNullOrWhiteSpace(cfg.Server))
        {
            var s = Prompt.Ask("Welcome to Nimbus", "Your Nimbus address (as you open it in the browser):", "http://localhost:8787");
            if (string.IsNullOrWhiteSpace(s)) return;
            cfg.Server = s.Trim().TrimEnd('/');
            cfg.Save();
        }
        Application.Run(new MainForm(cfg, args.Contains("--minimized")));
    }
}

static class NativeMethods
{
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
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
