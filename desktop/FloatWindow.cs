using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace NimbusDesktop;

// A section or chat in a window of its own (public/windows.js opens it with window.open). A normal Windows window: it
// goes to any monitor, has its own taskbar button and stays open when the main window is closed to the tray.
sealed class FloatWindow : Form
{
    // The page that opened this one brings it forward with window.focus(), which only Windows can do here.
    const string FrontScript = "if (self === top) window.focus = () => chrome.webview.postMessage({ front: true });";
    // Runs the page's own "unsent text or unsaved changes" checks.
    const string DirtyScript = "(() => { const e = new Event('beforeunload', { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })()";
    readonly Config cfg;
    readonly string key; // what it was opened with, like bot:3 or studio: its place is remembered by that
    readonly WebView2 web = new() { Dock = DockStyle.Fill };
    bool sure, asking, placed;
    public CoreWebView2 Core => web.CoreWebView2;

    FloatWindow(Config cfg, string key) { this.cfg = cfg; this.key = key; Text = "Nimbus"; Icon = MainForm.AppIcon; StartPosition = FormStartPosition.Manual; MinimumSize = new Size(280, 240); Controls.Add(web); }

    // /?win=<id>&out=1#<what it shows>
    public static bool Is(string uri) => Uri.TryCreate(uri, UriKind.Absolute, out var u) && u.AbsolutePath == "/" && u.Query.Contains("win=") && u.Query.Contains("out=1");

    // Scripts must be there before the window is handed to the page, and events come after: see WebView2's NewWindow.
    public static async Task<FloatWindow> Open(Config cfg, CoreWebView2Environment env, CoreWebView2NewWindowRequestedEventArgs e, int others, params string[] scripts)
    {
        var f = new FloatWindow(cfg, Uri.UnescapeDataString(new Uri(e.Uri).Fragment.TrimStart('#')));
        try
        {
            f.Place(e.WindowFeatures, others); f.Show();
            await f.web.EnsureCoreWebView2Async(env);
            f.Core.Settings.IsStatusBarEnabled = false;
            foreach (var s in scripts.Append(FrontScript)) await f.Core.AddScriptToExecuteOnDocumentCreatedAsync(s);
            e.NewWindow = f.Core;
            f.Core.DocumentTitleChanged += (_, _) => f.Text = string.IsNullOrEmpty(f.Core.DocumentTitle) ? "Nimbus" : f.Core.DocumentTitle;
            f.Core.WindowCloseRequested += (_, _) => { f.sure = true; f.Close(); };
            return f;
        }
        catch { f.sure = true; f.Close(); throw; }
    }

    void Place(CoreWebView2WindowFeatures want, int others)
    {
        cfg.Windows.TryGetValue(key, out var at);
        var b = at is { Length: 5 } ? new Rectangle(at[0], at[1], at[2], at[3]) : Rectangle.Empty;
        // Somewhere new, or the monitor it was on is gone: the middle of the monitor you're using.
        if (b.IsEmpty || !Screen.AllScreens.Any(s => { var v = Rectangle.Intersect(s.WorkingArea, new Rectangle(b.X, b.Y, b.Width, 40)); return v.Width >= 80 && v.Height >= 20; }))
        {
            var area = Screen.FromPoint(Cursor.Position).WorkingArea; var scale = DeviceDpi / 96.0;
            int w = Math.Min(b.IsEmpty ? (int)((want.HasSize ? want.Width : 460) * scale) : b.Width, area.Width), h = Math.Min(b.IsEmpty ? (int)((want.HasSize ? want.Height : 640) * scale) : b.Height, area.Height), step = others % 8 * 32;
            b = new Rectangle(Math.Min(area.X + (area.Width - w) / 2 + step, area.Right - w), Math.Min(area.Y + (area.Height - h) / 2 + step, area.Bottom - h), w, h);
        }
        _ = Handle; Location = b.Location; Bounds = b; // first onto that monitor, then its size there: monitors can scale differently
        if (at is { Length: 5 } && at[4] == 1) WindowState = FormWindowState.Maximized;
        placed = true;
    }
    void Remember()
    {
        if (!placed) return;
        var b = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds; int max = WindowState == FormWindowState.Maximized ? 1 : 0;
        if (cfg.Windows.TryGetValue(key, out var was) && was.SequenceEqual(new[] { b.X, b.Y, b.Width, b.Height, max })) return;
        // A new list each time: the PC link's thread may be writing the settings file right now.
        var all = new Dictionary<string, int[]>(cfg.Windows.Where(w => w.Key != key).TakeLast(59)) { [key] = new[] { b.X, b.Y, b.Width, b.Height, max } };
        cfg.Windows = all;
        try { cfg.Save(); } catch (IOException) { } // remembered the next time
    }
    public void Front() { if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal; Activate(); }
    public void End() { sure = true; Close(); }

    protected override void OnResizeEnd(EventArgs e) { base.OnResizeEnd(e); Remember(); }
    protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); MainForm.SetCaption(this, "#161617"); }
    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!sure && e.CloseReason == CloseReason.UserClosing && Core != null) { e.Cancel = true; AskThenClose(); return; }
        Remember(); base.OnFormClosing(e);
    }
    async void AskThenClose()
    {
        if (asking) return; asking = true;
        try
        {
            var page = Core.ExecuteScriptAsync(DirtyScript);
            bool dirty = await Task.WhenAny(page, Task.Delay(2000)) == page && await page == "true"; // a page that hangs can still be closed
            if (IsDisposed || dirty && MessageBox.Show(this, "This window has unsent text or unsaved changes. Close it anyway?", "Nimbus", MessageBoxButtons.YesNo, MessageBoxIcon.Warning) != DialogResult.Yes) return;
        }
        catch (Exception x) when (x is InvalidOperationException or System.Runtime.InteropServices.COMException) { } // its page already ended
        finally { asking = false; }
        End();
    }
}
