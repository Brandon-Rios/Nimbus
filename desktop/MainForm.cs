using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Win32;

namespace NimbusDesktop;

// The Nimbus window: your Nimbus server's pages in WebView2, plus a tray icon to open, pause and quit. This
// PC's settings are on Nimbus's own pages (DesktopSettings.cs). Closing the window keeps
// Nimbus in the tray (so the PC link and notifications keep working); Quit from the tray menu exits.
public partial class MainForm : Form
{
    public static readonly Icon AppIcon = LoadIcon();
    readonly Config cfg;
    readonly WebView2 web = new() { Dock = DockStyle.Fill };
    readonly NotifyIcon tray = new();
    readonly ToolStripMenuItem pcItem = new(), versionItem = new() { Visible = false };
    bool startWithWindows;
    readonly PcLink pc;
    readonly Updater updater;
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
        pc = new PcLink(cfg, this);
        pc.StatusChanged += () => BeginInvoke(UpdateMenu);

        var menu = new ContextMenuStrip();
        menu.Items.Add("Open Nimbus", null, (_, _) => ShowMain());
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(pcItem);
        pcItem.Click += (_, _) => TogglePc();
        menu.Items.Add(versionItem);
        versionItem.Click += (_, _) => { if (updater.Ready) UpdateNow(); };
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Quit Nimbus", null, (_, _) => { quitting = true; Close(); });
        tray.Icon = AppIcon; tray.Text = "Nimbus"; tray.ContextMenuStrip = menu; tray.Visible = true;
        tray.DoubleClick += (_, _) => ShowMain();
        UpdateMenu();

        if (minimized) { WindowState = FormWindowState.Minimized; ShowInTaskbar = false; Load += (_, _) => Hide(); }
        _ = InitWeb();
        pc.Start();
        updater = new Updater(cfg, async () =>
        {
            if (web.CoreWebView2 == null) return null;
            var list = await web.CoreWebView2.CookieManager.GetCookiesAsync(cfg.Server);
            return string.Join("; ", list.Select(c => $"{c.Name}={c.Value}"));
        });
        // Automatic updates: check a minute after start, then every hour.
        var timer = new System.Windows.Forms.Timer { Interval = 60_000 };
        timer.Tick += (_, _) =>
        {
            // A downloaded update installs when the window is closed, or after 2 minutes without keyboard or mouse use,
            // but not while a section or chat is open in its own window.
            if (updater.Ready && !Installer.Machine && floats.Count == 0 && (!Visible || IdleFor() > TimeSpan.FromMinutes(2))) { QuietRestart(); return; }
            if (cfg.AutoUpdate && DateTime.Now >= nextCheck) { nextCheck = DateTime.Now.AddHours(1); CheckUpdates(false); }
        };
        timer.Start();
        if (Environment.GetCommandLineArgs().Contains("--updated")) Load += (_, _) => Toast($"Nimbus updated to {Updater.Current}.");
    }

    // Looks for an update and downloads it. It's installed when you press Restart, close the window or step away.
    async void CheckUpdates(bool manual)
    {
        if (Installer.Machine && !manual)
        {
            if (!await updater.Check(false) && updater.Phase == "available" && toldAbout != updater.Latest) { toldAbout = updater.Latest; Toast($"Nimbus {updater.Latest} is available. Open Settings → Your PC to install it."); }
            return;
        }
        if (await updater.Check(true) && !manual && Visible) Toast($"Nimbus {updater.Latest} is ready. It installs when you close the window or step away for 2 minutes.");
        if (updater.Phase == "error") nextCheck = DateTime.Now.AddMinutes(15);
        UpdateMenu(); if (updater.Ready && !Visible && !Installer.Machine) QuietRestart();
    }
    string toldAbout = ""; DateTime nextCheck = DateTime.Now.AddMinutes(1);
    // The button on the settings page.
    async void UpdateNow()
    {
        if (!updater.Ready) { CheckUpdates(true); return; }
        if (await Working() && MessageBox.Show(this, "WanGP is working on something. Restarting stops it.", "Nimbus", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return;
        RestartForUpdate();
    }
    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)] struct LastInput { public uint Size, Time; }
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LastInput li);
    static TimeSpan IdleFor()
    {
        var li = new LastInput { Size = 8 };
        return GetLastInputInfo(ref li) ? TimeSpan.FromMilliseconds(unchecked((uint)Environment.TickCount - li.Time)) : TimeSpan.Zero;
    }
    // Not while WanGP, which stops with Nimbus, is making something.
    bool asking;
    async void QuietRestart()
    {
        if (asking || floats.Count > 0) return; asking = true;
        try { if (await Working()) return; } finally { asking = false; }
        if (!quitting && !IsDisposed) RestartForUpdate();
    }
    void RestartForUpdate()
    {
        try { if (Installer.Machine) updater.ApplyShared(!Visible); else if (updater.Apply()) Updater.Restart(!Visible); else return; }
        catch (Exception e) { updater.Failed(e.Message); UpdateMenu(); Toast("Couldn't update: " + e.Message); return; } // tried again at the next check
        quitting = true; Close();
    }

    const string CaptionScript = "addEventListener('DOMContentLoaded',()=>{const s=()=>{const c=getComputedStyle(document.body).getPropertyValue('--side').trim();if(c)chrome.webview.postMessage({caption:c})};s();new MutationObserver(s).observe(document.documentElement,{attributes:true,subtree:false});new MutationObserver(s).observe(document.body,{attributes:true});matchMedia('(prefers-color-scheme: dark)').addEventListener('change',s)})";
    string DesktopScript => "window.NimbusDesktop = { linked: " + (string.IsNullOrEmpty(cfg.Token) ? "false" : "true") + ", settings: 2, name: " + System.Text.Json.JsonSerializer.Serialize(Environment.MachineName) + " };";

    // What every Nimbus page here gets, in the main window and in windows of its own.
    void Guard(CoreWebView2 core, Form window)
    {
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
            if (MessageBox.Show(window, msg, "Nimbus", MessageBoxButtons.YesNo, pin == null ? MessageBoxIcon.Question : MessageBoxIcon.Warning) != DialogResult.Yes) { e.Action = CoreWebView2ServerCertificateErrorAction.Cancel; return; }
            lock (cfg.Pins) cfg.Pins[host] = fp;
            cfg.Save();
            e.Action = CoreWebView2ServerCertificateErrorAction.AlwaysAllow;
        };
        // Links to other sites open in your normal browser; Nimbus pages stay here.
        core.NewWindowRequested += (_, e) =>
        {
            if (!SameHost(e.Uri)) { e.Handled = true; OpenExternal(e.Uri); }
            else if (FloatWindow.Is(e.Uri)) OpenFloat(core, e);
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
    }
    readonly List<FloatWindow> floats = new();
    async void OpenFloat(CoreWebView2 opener, CoreWebView2NewWindowRequestedEventArgs e)
    {
        e.Handled = true; // without a window of ours there is none
        using var wait = e.GetDeferral();
        try
        {
            var f = await FloatWindow.Open(cfg, opener.Environment, e, floats.Count, CaptionScript, DesktopScript);
            floats.Add(f); f.FormClosed += (_, _) => floats.Remove(f);
            Guard(f.Core, f);
            f.Core.WebMessageReceived += (_, m) => OnWebMessage(f.Core, f, m);
        }
        catch (Exception x) { Toast("Couldn't open the window: " + x.Message); }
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
        Guard(core, this);
        core.DocumentTitleChanged += (_, _) => Text = string.IsNullOrEmpty(core.DocumentTitle) ? "Nimbus" : core.DocumentTitle;
        core.WebMessageReceived += (_, e) => OnWebMessage(core, this, e);
        // Paint the Windows title bar in the page's sidebar color so it blends in (light and dark theme).
        await core.AddScriptToExecuteOnDocumentCreatedAsync(CaptionScript);
        // A failed startup should always offer a way to correct a stale host or port.
        int attempts = 0;
        ulong navigation = 0;
        core.NavigationStarting += (_, e) => navigation = e.NavigationId;
        core.NavigationCompleted += async (_, e) =>
        {
            if (e.IsSuccess) { attempts = 0; return; }
            if (cfg.Solo || e.WebErrorStatus is not (CoreWebView2WebErrorStatus.CannotConnect or
                CoreWebView2WebErrorStatus.HostNameNotResolved or CoreWebView2WebErrorStatus.ServerUnreachable or
                CoreWebView2WebErrorStatus.Timeout or CoreWebView2WebErrorStatus.ConnectionReset or
                CoreWebView2WebErrorStatus.Disconnected)) return;
            var id = e.NavigationId;
            var error = e.WebErrorStatus;
            bool retry = attempts++ == 0;
            await Task.Delay(retry ? 1500 : 100);
            if (IsDisposed || quitting || id != navigation) return;
            if (retry) core.Navigate(cfg.Server);
            else { attempts = 0; ConnectionDialog(error.ToString()); }
        };
        // Once signed in, offer to link this PC (asked once; Settings → Your PC can do it later).
        core.NavigationCompleted += (_, e) =>
        {
            if (cfg.Solo || !e.IsSuccess || cfg.AskedLink || !string.IsNullOrEmpty(cfg.Token) || !SameHost(core.Source) || new Uri(core.Source).AbsolutePath.StartsWith("/login")) return;
            cfg.AskedLink = true; cfg.Save();
            BeginInvoke(() =>
            {
                if (MessageBox.Show(this, "Let your Nimbus bots work on this PC?\n\nYou choose which bots in Server settings → Your PC, and this PC asks you the first time a bot uses a folder or runs a command, and before it controls the screen. You can pause it any time in Settings → Your PC or from the tray icon.", "Nimbus", MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.Yes) LinkPc();
            });
        };
        // Tell the page it's inside the Windows app, so Server settings can offer one-click linking.
        await core.AddScriptToExecuteOnDocumentCreatedAsync(DesktopScript);
        // Solo mode: the local server has the app's password, so the window gets its session cookie directly.
        if (cfg.Solo)
        {
            var token = await Solo.SessionCookieAsync(cfg);
            if (token != null) core.CookieManager.AddOrUpdateCookie(core.CookieManager.CreateCookie("nimbus_session", token, "127.0.0.1", "/"));
        }
        core.Navigate(cfg.Server);
    }

    [System.Runtime.InteropServices.DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int v, int size);
    public static void SetCaption(Form window, string css)
    {
        try
        {
            var c = ColorTranslator.FromHtml(css.StartsWith('#') ? css : "#161617");
            bool dark = c.GetBrightness() < 0.5f;
            int on = dark ? 1 : 0, bgr = c.R | (c.G << 8) | (c.B << 16), text = dark ? 0xECECEC : 0x1A1A1A;
            DwmSetWindowAttribute(window.Handle, 20, ref on, 4);     // dark title bar (Windows 10 20H1+)
            DwmSetWindowAttribute(window.Handle, 35, ref bgr, 4);    // caption color (Windows 11)
            DwmSetWindowAttribute(window.Handle, 34, ref bgr, 4);    // border color
            DwmSetWindowAttribute(window.Handle, 36, ref text, 4);   // caption text
            window.BackColor = c;
        }
        catch { }
    }
    protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); SetCaption(this, "#161617"); }

    bool SameHost(string uri)
    {
        try { return new Uri(uri).Host.Equals(new Uri(cfg.Server).Host, StringComparison.OrdinalIgnoreCase); } catch { return false; }
    }
    static void OpenExternal(string uri)
    {
        if (uri.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || uri.StartsWith("https://", StringComparison.OrdinalIgnoreCase) || uri.StartsWith("mailto:", StringComparison.OrdinalIgnoreCase))
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(uri) { UseShellExecute = true });
    }

    bool editingServer;
    void ConnectionDialog(string error)
    {
        if (editingServer || cfg.Solo) return;
        editingServer = true;
        try
        {
            var next = ServerDialog.Ask(this, cfg, cfg.Server, error, editing: true);
            if (next == null) return;
            if (next == cfg.Server) { web.CoreWebView2?.Navigate(cfg.Server); return; }
            pc.Stop();
            cfg.Token = "";
            cfg.AskedLink = false;
            cfg.Folders.Clear();
            cfg.Commands?.Clear();
            foreach (var g in cfg.Studio.Apps) g.Bots.Clear(); cfg.Studio.Convert.Clear();
            cfg.Server = next;
            cfg.Save();
            Updater.Restart(false, updated: false);
            quitting = true;
            Close();
        }
        catch (Exception ex) { MessageBox.Show(this, ex.Message, "Nimbus"); }
        finally { editingServer = false; }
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
        if (!quitting && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; Hide(); if (updater.Ready && !Installer.Machine) BeginInvoke(QuietRestart); return; }
        pc.Stop(); tray.Visible = false; foreach (var f in floats.ToArray()) f.End();
        try { updater?.Apply(); } catch { } // a downloaded update is there the next time you open Nimbus
        base.OnFormClosing(e);
    }

    void UpdateMenu()
    {
        versionItem.Visible = updater?.Ready == true; versionItem.Text = "Restart to update to " + updater?.Latest;
        pcItem.Text = string.IsNullOrEmpty(cfg.Token) ? "PC access: not linked" : cfg.PcPaused ? "▶ Resume PC access" : "⏸ Pause PC access";
        pcItem.Enabled = !string.IsNullOrEmpty(cfg.Token);
        startWithWindows = Registry.GetValue(RunKey, "Nimbus", null) != null;
        tray.Text = "Nimbus · " + pc.Status;
    }
    void TogglePc()
    {
        cfg.PcPaused = !cfg.PcPaused; cfg.Save(); UpdateMenu();
        Toast(cfg.PcPaused ? "PC access paused. Bots can't use this PC." : "PC access is on.");
    }
    // Linking uses your Nimbus login in this window: the page asks Nimbus for a one-time code and hands it
    // to the app, which trades it for this PC's own key. Nothing to type.
    const string LinkScript = "fetch('/api/pc/code',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}).then(r=>r.ok?r.json():Promise.reject(r.status)).then(j=>chrome.webview.postMessage({pcCode:j.code})).catch(e=>chrome.webview.postMessage({pcError:String(e)}))";
    public async void LinkPc()
    {
        if (web.CoreWebView2 == null) return;
        ShowMain();
        await web.CoreWebView2.ExecuteScriptAsync(LinkScript);
    }
    async void OnWebMessage(CoreWebView2 core, Form window, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!SameHost(e.Source)) return;
        System.Text.Json.Nodes.JsonNode m;
        try { m = System.Text.Json.Nodes.JsonNode.Parse(e.WebMessageAsJson); } catch { return; }
        if (m?["caption"] != null) { SetCaption(window, (string)m["caption"]); return; }
        if (m?["front"] != null) { (window as FloatWindow)?.Front(); return; }
        if (m?["desktop"] != null) { await Settings(core, e, m); return; }
        if (m?["linkPc"] != null) { LinkPc(); return; }
        if (m?["pcError"] != null) { await LinkByApproval(); return; }
        var code = (string)m?["pcCode"];
        if (code == null) return;
        var err = await pc.Pair(code);
        if (err != null) MessageBox.Show(this, "Couldn't link: " + err, "Nimbus", MessageBoxButtons.OK, MessageBoxIcon.Error);
        else Toast($"{Environment.MachineName} is linked. Choose which bots may use it in Server settings → Your PC.");
        UpdateMenu();
        await web.CoreWebView2.ExecuteScriptAsync("window.dispatchEvent(new Event('nimbus-pc-linked'))");
    }
    // Not signed in here (or the login didn't work): ask Nimbus and let you approve from any signed-in device.
    bool linking;
    async Task LinkByApproval()
    {
        if (linking) return;
        linking = true;
        var err = await pc.RequestLink((check) => BeginInvoke(() => MessageBox.Show(this, $"In Nimbus (on any device) open Server settings → Your PC and approve {Environment.MachineName}.\n\nIt should show the number {check}. This PC links as soon as you approve.", "Link this PC", MessageBoxButtons.OK, MessageBoxIcon.Information)));
        linking = false;
        if (err != null) MessageBox.Show(this, "Couldn't link: " + err, "Nimbus", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        else Toast($"{Environment.MachineName} is linked. Choose which bots may use it in Server settings → Your PC.");
        UpdateMenu();
        if (web.CoreWebView2 != null) await web.CoreWebView2.ExecuteScriptAsync("window.dispatchEvent(new Event('nimbus-pc-linked'))");
    }

    const string RunKey = @"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Run";
    void SetStartup(bool on)
    {
        using var k = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true);
        if (on) k.SetValue("Nimbus", $"\"{Environment.ProcessPath}\" --minimized"); else k.DeleteValue("Nimbus", false);
        UpdateMenu();
    }

    // Asks you on this PC (called from the PC link's background thread).
    public int Ask(string who, string action, string detail, string note, string[] buttons, bool warn)
        => (int)Invoke(() => AskDialog.Ask(who, action, detail, note, buttons, warn));
}
