using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace NimbusDesktop;

public sealed class MainForm : Form
{
    public static readonly Icon AppIcon = Icon.ExtractAssociatedIcon(Environment.ProcessPath);
    readonly Config cfg;
    readonly WebView2 web = new() { Dock = DockStyle.Fill };
    readonly NotifyIcon tray;
    bool quitting;

    public MainForm(Config config, bool minimized)
    {
        cfg = config;
        Text = cfg.Solo ? "Nimbus · Solo" : "Nimbus · " + new Uri(cfg.Server).Host;
        Icon = AppIcon;
        Size = new Size(1280, 860);
        MinimumSize = new Size(480, 480);
        StartPosition = FormStartPosition.CenterScreen;
        Controls.Add(web);
        var menu = new ContextMenuStrip();
        tray = new NotifyIcon { Text = Text.Length > 60 ? "Nimbus" : Text,
            Icon = AppIcon, ContextMenuStrip = menu, Visible = true };
        void Open() { Show(); WindowState = FormWindowState.Normal; Activate(); }
        tray.DoubleClick += (_, _) => Open();
        menu.Items.Add("Open Nimbus", null, (_, _) => Open());
        menu.Items.Add("Reload", null, (_, _) => web.CoreWebView2?.Reload());
        if (!cfg.Solo) menu.Items.Add("Server address…", null, (_, _) => ConnectionDialog(null));
        menu.Items.Add("Switch mode…", null, (_, _) => {
            MessageBox.Show("After Nimbus closes, open Nimbus Setup from Start.");
            quitting = true; Close();
        });
        menu.Items.Add("Quit", null, (_, _) => { quitting = true; Close(); });
        FormClosing += (_, e) => {
            if (!quitting && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; Hide(); }
            else tray.Dispose();
        };
        Shown += async (_, _) => {
            if (minimized) Hide();
            try { await InitWeb(); }
            catch (Exception ex) { MessageBox.Show(ex.Message, "Cannot open Nimbus"); }
        };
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
        // Solo mode: the local server has the app's password, so the window gets its session cookie directly.
        if (cfg.Solo)
        {
            var token = await Solo.SessionCookieAsync(cfg);
            if (token != null) core.CookieManager.AddOrUpdateCookie(core.CookieManager.CreateCookie("nimbus_session", token, "127.0.0.1", "/"));
        }
        core.Navigate(cfg.Server);
    }


    bool SameHost(string address) => Uri.TryCreate(address, UriKind.Absolute, out var uri)
        && uri.GetLeftPart(UriPartial.Authority) == cfg.Server;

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
            cfg.Token = "";
            cfg.AskedLink = false;
            cfg.Folders.Clear();
            cfg.Server = next;
            cfg.Save();
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(Application.ExecutablePath) { UseShellExecute = false });
            quitting = true;
            Close();
        }
        catch (Exception ex) { MessageBox.Show(this, ex.Message, "Nimbus"); }
        finally { editingServer = false; }
    }
}
