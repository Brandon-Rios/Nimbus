using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Win32;

namespace NimbusDesktop;

// The Nimbus window: your Nimbus server's pages in WebView2, plus a tray icon. Closing the window keeps
// Nimbus in the tray (so notifications and routines keep working); Quit from the tray menu exits.
public class MainForm : Form
{
    public static readonly Icon AppIcon = LoadIcon();
    readonly Config cfg;
    readonly WebView2 web = new() { Dock = DockStyle.Fill };
    readonly NotifyIcon tray = new();
    readonly ToolStripMenuItem startItem = new("Start with Windows");
    readonly Updater updater;
    readonly ToolStripMenuItem autoItem = new("Update automatically"), versionItem = new() { Enabled = false };
    bool restartPending;
    bool quitting;

    static Icon LoadIcon()
    {
        using var s = typeof(MainForm).Assembly.GetManifestResourceStream("NimbusDesktop.nimbus.ico");
        return s != null ? new Icon(s) : SystemIcons.Application;
    }

    public MainForm(Config cfg, bool minimized)
    {
        this.cfg = cfg;
        Text = "Nimbus"; Icon = AppIcon; Width = 1280; Height = 860; StartPosition = FormStartPosition.CenterScreen;
        Controls.Add(web);

        var menu = new ContextMenuStrip();
        menu.Items.Add("Open Nimbus", null, (_, _) => ShowMain());
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(startItem);
        startItem.Click += (_, _) => SetStartup(!startItem.Checked);
        menu.Items.Add("Change server…", null, (_, _) => ChangeServer());
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(versionItem);
        versionItem.Click += (_, _) => { if (restartPending) RestartForUpdate(); };
        menu.Items.Add("Check for updates", null, (_, _) => CheckUpdates(true));
        menu.Items.Add(autoItem);
        autoItem.Click += (_, _) => { cfg.AutoUpdate = !cfg.AutoUpdate; cfg.Save(); UpdateMenu(); };
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Quit Nimbus", null, (_, _) => { quitting = true; Close(); });
        tray.Icon = AppIcon; tray.Text = "Nimbus"; tray.ContextMenuStrip = menu; tray.Visible = true;
        tray.DoubleClick += (_, _) => ShowMain();
        UpdateMenu();

        if (minimized) { WindowState = FormWindowState.Minimized; ShowInTaskbar = false; Load += (_, _) => Hide(); }
        _ = InitWeb();
        updater = new Updater(cfg, async () =>
        {
            if (web.CoreWebView2 == null) return null;
            var list = await web.CoreWebView2.CookieManager.GetCookiesAsync(cfg.Server);
            return string.Join("; ", list.Select(c => $"{c.Name}={c.Value}"));
        });
        // Automatic updates: check a minute after start, then every 6 hours.
        var timer = new System.Windows.Forms.Timer { Interval = 60_000 };
        var nextCheck = DateTime.Now.AddMinutes(1);
        timer.Tick += (_, _) =>
        {
            if (restartPending && !Visible) { RestartForUpdate(); return; }
            if (cfg.AutoUpdate && DateTime.Now >= nextCheck) { nextCheck = DateTime.Now.AddHours(6); CheckUpdates(false); }
        };
        timer.Start();
        if (Environment.GetCommandLineArgs().Contains("--updated")) Load += (_, _) => Toast($"Nimbus updated to {Updater.Current}.");
    }

    bool updating;
    async void CheckUpdates(bool manual)
    {
        if (updating) return;
        updating = true;
        try
        {
            var info = await updater.Check();
            UpdateMenu();
            if (info == null) { if (manual) MessageBox.Show(this, $"Nimbus is up to date ({Updater.Current}).", "Nimbus", MessageBoxButtons.OK, MessageBoxIcon.Information); return; }
            if (manual && MessageBox.Show(this, $"Update Nimbus from {Updater.Current} to {info["version"]}? It restarts in a few seconds.", "Nimbus", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return;
            await updater.Install(info);
            // Restart now if you asked or the window is closed; otherwise once you close it (or right away from the tray).
            if (manual || !Visible) RestartForUpdate();
            else { restartPending = true; versionItem.Text = $"Restart to update to {info["version"]}"; versionItem.Enabled = true; Toast($"Nimbus {info["version"]} is ready. It installs when you close the window, or choose Restart in the tray."); }
        }
        catch (Exception e) { if (manual) MessageBox.Show(this, "Couldn't update: " + e.Message, "Nimbus", MessageBoxButtons.OK, MessageBoxIcon.Warning); }
        finally { updating = false; }
    }
    void RestartForUpdate()
    {
        Updater.Restart(!Visible);
        quitting = true; Close();
    }

    async Task InitWeb()
    {
        var data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Nimbus", "WebView2");
        try
        {
            var env = await CoreWebView2Environment.CreateAsync(null, data);
            await web.EnsureCoreWebView2Async(env);
        }
        catch (Exception e)
        {
            MessageBox.Show("Nimbus needs the Microsoft Edge WebView2 Runtime (built into Windows 11).\n\n" + e.Message, "Nimbus", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }
        var core = web.CoreWebView2;
        core.Settings.IsStatusBarEnabled = false;
        // Nimbus's HTTPS port uses its own certificate: trust it only for the server you set.
        core.ServerCertificateErrorDetected += (_, e) =>
        {
            if (!SameHost(e.RequestUri)) return;
            var host = new Uri(e.RequestUri).Host.ToLowerInvariant();
            var fp = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(e.ServerCertificate.ToX509Certificate2().GetRawCertData()));
            string pin; lock (cfg.Pins) cfg.Pins.TryGetValue(host, out pin);
            if (pin == fp) { e.Action = CoreWebView2ServerCertificateErrorAction.AlwaysAllow; return; }
            var msg = pin == null
                ? $"{host} uses its own certificate. Trust it on this PC?\n\nFingerprint:\n{fp}"
                : $"WARNING: the certificate of {host} changed since you last connected. Only trust it if you just changed Nimbus's address or certificate.\n\nNew fingerprint:\n{fp}";
            if (MessageBox.Show(this, msg, "Nimbus", MessageBoxButtons.YesNo, pin == null ? MessageBoxIcon.Question : MessageBoxIcon.Warning) != DialogResult.Yes) { e.Action = CoreWebView2ServerCertificateErrorAction.Cancel; return; }
            lock (cfg.Pins) cfg.Pins[host] = fp;
            cfg.Save();
            e.Action = CoreWebView2ServerCertificateErrorAction.AlwaysAllow;
        };
        // Links to other sites open in your normal browser; Nimbus pages stay here.
        core.NewWindowRequested += (_, e) =>
        {
            if (!SameHost(e.Uri)) { e.Handled = true; OpenExternal(e.Uri); }
        };
        core.NavigationStarting += (_, e) =>
        {
            if (!SameHost(e.Uri) && e.Uri.StartsWith("http", StringComparison.OrdinalIgnoreCase) && !e.Uri.StartsWith("about:")) { e.Cancel = true; OpenExternal(e.Uri); }
        };
        // Notifications and microphone (voice dictation) for your Nimbus only.
        core.PermissionRequested += (_, e) =>
        {
            if (SameHost(e.Uri) && (e.PermissionKind == CoreWebView2PermissionKind.Notifications || e.PermissionKind == CoreWebView2PermissionKind.Microphone || e.PermissionKind == CoreWebView2PermissionKind.ClipboardRead))
                e.State = CoreWebView2PermissionState.Allow;
        };
        core.DocumentTitleChanged += (_, _) => Text = string.IsNullOrEmpty(core.DocumentTitle) ? "Nimbus" : core.DocumentTitle;
        // Paint the Windows title bar in the page's sidebar color so it blends in (light and dark theme).
        await core.AddScriptToExecuteOnDocumentCreatedAsync("addEventListener('DOMContentLoaded',()=>{const s=()=>{const c=getComputedStyle(document.body).getPropertyValue('--side').trim();if(c)chrome.webview.postMessage({caption:c})};s();new MutationObserver(s).observe(document.documentElement,{attributes:true,subtree:false});new MutationObserver(s).observe(document.body,{attributes:true});matchMedia('(prefers-color-scheme: dark)').addEventListener('change',s)})");
        // Solo mode: the local server has the app's password, so the window gets its session cookie directly.
        if (cfg.Solo)
        {
            var token = await Solo.SessionCookieAsync(cfg);
            if (token != null) core.CookieManager.AddOrUpdateCookie(core.CookieManager.CreateCookie("nimbus_session", token, "127.0.0.1", "/"));
        }
        core.Navigate(cfg.Server);
    }

    [System.Runtime.InteropServices.DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int v, int size);
    void SetCaption(string css)
    {
        try
        {
            var c = ColorTranslator.FromHtml(css.StartsWith('#') ? css : "#161617");
            bool dark = c.GetBrightness() < 0.5f;
            int on = dark ? 1 : 0, bgr = c.R | (c.G << 8) | (c.B << 16), text = dark ? 0xECECEC : 0x1A1A1A;
            DwmSetWindowAttribute(Handle, 20, ref on, 4);     // dark title bar (Windows 10 20H1+)
            DwmSetWindowAttribute(Handle, 35, ref bgr, 4);    // caption color (Windows 11)
            DwmSetWindowAttribute(Handle, 34, ref bgr, 4);    // border color
            DwmSetWindowAttribute(Handle, 36, ref text, 4);   // caption text
            BackColor = c;
        }
        catch { }
    }
    protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); SetCaption("#161617"); }

    bool SameHost(string uri)
    {
        try { return new Uri(uri).Host.Equals(new Uri(cfg.Server).Host, StringComparison.OrdinalIgnoreCase); } catch { return false; }
    }
    static void OpenExternal(string uri)
    {
        if (uri.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || uri.StartsWith("https://", StringComparison.OrdinalIgnoreCase) || uri.StartsWith("mailto:", StringComparison.OrdinalIgnoreCase))
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(uri) { UseShellExecute = true });
    }

    public void ShowMain()
    {
        ShowInTaskbar = true; Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
    }
    public void Toast(string text) => tray.ShowBalloonTip(4000, "Nimbus", text, ToolTipIcon.Info);

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!quitting && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; Hide(); if (restartPending) BeginInvoke(RestartForUpdate); return; }
        tray.Visible = false;
        base.OnFormClosing(e);
    }

    void UpdateMenu()
    {
        startItem.Checked = Registry.GetValue(RunKey, "Nimbus", null) != null;
        autoItem.Checked = cfg.AutoUpdate;
        if (!restartPending) versionItem.Text = $"Version {Updater.Current}" + (updater?.Latest != null && updater.Latest != Updater.Current ? $" (server has {updater.Latest})" : "");
        tray.Text = "Nimbus";
    }
    void ChangeServer()
    {
        var s = Prompt.Ask("Nimbus server", "Your Nimbus address:", cfg.Server);
        if (string.IsNullOrWhiteSpace(s)) return;
        cfg.Server = s.Trim().TrimEnd('/'); cfg.Save();
        web.CoreWebView2?.Navigate(cfg.Server);
    }

    const string RunKey = @"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Run";
    void SetStartup(bool on)
    {
        using var k = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true);
        if (on) k.SetValue("Nimbus", $"\"{Environment.ProcessPath}\" --minimized"); else k.DeleteValue("Nimbus", false);
        UpdateMenu();
    }

}
