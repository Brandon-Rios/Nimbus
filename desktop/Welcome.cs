using System.Diagnostics;
using System.Drawing.Drawing2D;

namespace NimbusDesktop;

// Shared artwork and spacing for setup and first launch.
sealed class Welcome : Form
{
    static readonly Color Ink = Color.FromArgb(17, 35, 68);
    static readonly Color Slate = Color.FromArgb(72, 91, 120);
    static readonly Color Blue = Color.FromArgb(24, 86, 216);
    readonly Bitmap cloud;
    public Welcome(string title)
    {
        Text = title;
        Icon = MainForm.AppIcon;
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(760, 452);
        BackColor = Color.White;
        DoubleBuffered = true;
        using var stream = typeof(Welcome).Assembly.GetManifestResourceStream("cloud.png");
        using var image = Image.FromStream(stream);
        cloud = new Bitmap(image);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) cloud?.Dispose();
        base.Dispose(disposing);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        var g = e.Graphics;
        g.ScaleTransform(ClientSize.Width / 760f, ClientSize.Height / 452f);
        var area = new Rectangle(0, 0, 268, 452);
        using var sky = new LinearGradientBrush(area, Color.FromArgb(11, 24, 63), Color.FromArgb(36, 93, 195), 72f);
        g.FillRectangle(sky, area);
        using var mist = new SolidBrush(Color.FromArgb(55, 169, 221, 255));
        var random = new Random(29);
        for (int i = 0; i < 74; i++)
            g.FillRectangle(mist, random.Next(264), random.Next(450), 3, 3);
        foreach (var (x,y) in new[] { (44,95), (210,56), (235,200), (30,254), (188,358), (72,379) })
        {
            g.FillRectangle(Brushes.LightCyan, x-5,y,13,3);
            g.FillRectangle(Brushes.LightCyan, x,y-5,3,13);
        }
        for (int row = 0; row < 2; row++)
            for (int x = 0; x < 268; x += 4)
            {
                int y = 395 + row*26 + (int)(Math.Sin(x/32.0 + row*3)*5 + Math.Cos(x/13.0)*2)*4;
                g.FillRectangle(mist, x, y, 4, 452-y);
            }
        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
        g.DrawImage(cloud, 47, 99, 174, 174);
        using var brand = new Font("Segoe UI", 36, FontStyle.Bold, GraphicsUnit.Pixel);
        using var center = new StringFormat { Alignment = StringAlignment.Center };
        g.DrawString("Nimbus", brand, Brushes.White, 134, 275, center);
    }

    public Label Copy(string text, int y, int height, float size = 11, bool bold = false)
    {
        var label = new Label { Text = text, Left = 306, Top = y, Width = 418, Height = height,
            ForeColor = bold ? Ink : Slate, Font = new Font("Segoe UI", size, bold ? FontStyle.Bold : FontStyle.Regular) };
        Controls.Add(label);
        return label;
    }

    public Button ActionButton(string text, int x, int y, int width, bool primary = false, int height = 46)
    {
        var button = new Button { Text = text, Left = x, Top = y, Width = width, Height = height,
            Font = new Font("Segoe UI", 10, FontStyle.Bold), FlatStyle = FlatStyle.Flat,
            Cursor = Cursors.Hand, ForeColor = primary ? Color.White : Ink,
            BackColor = primary ? Blue : Color.White };
        button.FlatAppearance.BorderSize = primary ? 0 : 1;
        button.FlatAppearance.BorderColor = Color.FromArgb(211, 223, 240);
        button.FlatAppearance.MouseOverBackColor = primary ? Color.RoyalBlue : Color.AliceBlue;
        Controls.Add(button);
        return button;
    }

    public void Uninstall()
    {
        Copy($"WINDOWS   /   {Updater.Current}", 21, 23, 9, true).ForeColor = Blue;
        var title = Copy("Uninstall Nimbus?", 52, 56, 22, true);
        var scope = Installer.Machine ? "everyone on this PC" : "your Windows account";
        var info = Copy($"Nimbus will close and remove the desktop app and shortcuts for {scope}.", 115, 75);
        var location = Copy(Installer.InstallDir, 192, 55, 10);
        var kept = Copy("What stays on this PC", 254, 26, 11, true);
        var note = Copy("Your chats, files and settings will stay in place. The separate Nimbus Server service is unaffected.", 282, 70, 10);
        var bar = new ProgressBar { Left = 310, Top = 213, Width = 407, Height = 10, Visible = false };
        Controls.Add(bar);
        var cancel = ActionButton("Cancel", 310, 364, 125);
        var remove = ActionButton("Uninstall Nimbus", 450, 364, 267, true);
        remove.BackColor = Color.FromArgb(177, 45, 65);
        remove.FlatAppearance.MouseOverBackColor = Color.FromArgb(150, 30, 51);
        bool busy = false, done = false;
        CancelButton = cancel;
        AcceptButton = cancel;
        cancel.Click += (_, _) => Close();
        FormClosing += (_, e) => { if (busy) e.Cancel = true; };
        remove.Click += async (_, _) => {
            if (done) { Close(); return; }
            if (busy) return;
            busy = true;
            cancel.Enabled = remove.Enabled = location.Visible = false;
            bar.Visible = true;
            title.Text = "Removing Nimbus";
            info.Text = "Closing Nimbus and removing the desktop app…";
            remove.Text = "Uninstalling…";
            try
            {
                var progress = new Progress<int>(n => bar.Value = n);
                await Task.Run(() => Installer.UninstallFiles(progress));
                done = true;
                title.Text = "Nimbus uninstalled";
                info.Text = "Choose Finish to close setup and remove the last application file.";
                cancel.Visible = false;
                remove.Text = "Finish";
                remove.BackColor = Blue;
                remove.FlatAppearance.MouseOverBackColor = Color.RoyalBlue;
                AcceptButton = remove;
                CancelButton = remove;
            }
            catch (Exception ex)
            {
                title.Text = "Uninstall paused";
                info.Text = ex.Message;
                info.Height = 126;
                remove.Text = "Try again";
            }
            finally
            {
                busy = bar.Visible = false;
                cancel.Enabled = remove.Enabled = true;
            }
        };
        ShowDialog();
    }

    public void Install(bool update)
    {
        var v = typeof(Welcome).Assembly.GetName().Version;
        Copy($"WINDOWS   /   {v.Major}.{v.Minor}.{v.Build}", 21, 23, 9, true).ForeColor = Blue;
        var title = Copy(update ? "Update Nimbus" : "Install Nimbus", 48, 52, 22, true);
        var intro = Copy("", 103, 46, 10);
        RadioButton Scope(string text, int x, int width) => new RadioButton {
            Left = x, Top = 151, Width = width, Height = 34, Text = text,
            ForeColor = Ink, Font = new Font("Segoe UI", 10, FontStyle.Bold) };
        var everyone = Scope("Everyone", 568, 148);
        var personal = Scope("Just me (recommended)", 310, 250);
        var destination = Copy("Install location", 203, 22, 10, true);
        var path = new TextBox { Left = 310, Top = 235, Width = 305, ReadOnly = true,
            BackColor = Color.White, ForeColor = Ink, Font = new Font("Segoe UI", 11) };
        var browse = ActionButton("Browse…", 626, 230, 91, false, 37);
        var shortcut = new CheckBox { Left = 309, Top = 286, Width = 410, Height = 29, Checked = true,
            Text = "  Add a desktop shortcut", Font = new Font("Segoe UI", 10), ForeColor = Ink };
        var bar = new ProgressBar { Left = 310, Top = 321, Width = 407, Height = 10, Visible = false };
        Controls.AddRange(new Control[] { everyone, personal, path, shortcut, bar });
        var fields = new Control[] { everyone, personal, path, browse, shortcut, destination };
        var shared = Installer.Registered(true);
        var local = Installer.Registered(false);
        var sharedPath = shared ?? Installer.DefaultDir(true);
        var localPath = local ?? Installer.DefaultDir(false);
        void RefreshScope()
        {
            path.Text = everyone.Checked ? sharedPath : localPath;
            browse.Enabled = !(everyone.Checked && shared != null);
            intro.Text = everyone.Checked
                ? (local == null ? "Available to all Windows users. Windows asks for administrator approval now and at every update."
                   : "Moves the app for all users. Your data stays private. Requires administrator approval.")
                : shared != null ? "Moves Nimbus to your Windows account, where it updates itself. Windows asks for approval once, to remove the shared copy."
                : "Installs for your Windows account. Nimbus updates itself, with no administrator approval.";
        }
        everyone.CheckedChanged += (_, _) => RefreshScope();
        everyone.Checked = Installer.Machine;
        personal.Checked = !Installer.Machine;
        RefreshScope();
        browse.Click += (_, _) => {
            using var picker = new FolderBrowserDialog {
                Description = "Choose a parent folder. Setup adds a Nimbus subfolder.",
                UseDescriptionForTitle = true, InitialDirectory = Path.GetDirectoryName(path.Text) };
            if (picker.ShowDialog(this) != DialogResult.OK) return;
            var folder = Path.TrimEndingDirectorySeparator(picker.SelectedPath);
            if (!string.Equals(Path.GetFileName(folder), "Nimbus", StringComparison.OrdinalIgnoreCase))
                folder = Path.Combine(folder, "Nimbus");
            if (everyone.Checked) sharedPath = folder; else localPath = folder;
            RefreshScope();
        };
        var cancel = ActionButton("Cancel", 310, 364, 125);
        var next = ActionButton(update ? "Update Nimbus" : "Install Nimbus", 450, 364, 267, true);
        AcceptButton = next;
        CancelButton = cancel;
        bool busy = false, done = false;
        FormClosing += (_, e) => { if (busy) e.Cancel = true; };
        cancel.Click += (_, _) => Close();
        next.Click += async (_, _) => {
            if (busy) return;
            try
            {
                if (done)
                {
                    Process.Start(new ProcessStartInfo(Installer.InstalledExe) { UseShellExecute = true });
                    Close();
                    return;
                }
                busy = true;
                Installer.Choose(everyone.Checked, path.Text);
                foreach (var field in fields) field.Visible = false;
                next.Enabled = cancel.Enabled = false;
                intro.Height = 156;
                bar.Style = Installer.Machine ? ProgressBarStyle.Marquee : ProgressBarStyle.Continuous;
                bar.Visible = true;
                title.Text = update ? "Updating Nimbus" : "Installing Nimbus";
                intro.Text = "Preparing the app and its local runtime…";
                next.Text = "Working…";
                var addShortcut = shortcut.Checked;
                var progress = new Progress<int>(percent => bar.Value = percent);
                await Installer.Apply(addShortcut, progress);
                bar.Value = 100;
                done = true;
                title.Text = "Nimbus is ready";
                intro.Text = update ? "Open your workspace or use Nimbus Setup in Start to change modes."
                    : "Open Nimbus to choose Solo, Server or Client. You can change modes later from Nimbus Setup in Start.";
                next.Text = "Open Nimbus";
                cancel.Text = "Later";
            }
            catch (Exception ex)
            {
                MessageBox.Show(this, ex.Message, "Nimbus Setup", MessageBoxButtons.OK, MessageBoxIcon.Information);
                if (!done)
                {
                    title.Text = "Review setup";
                    intro.Height = 46;
                    foreach (var field in fields) field.Visible = true;
                    RefreshScope();
                    next.Text = "Try again";
                }
            }
            finally
            {
                busy = bar.Visible = false;
                next.Enabled = cancel.Enabled = true;
            }
        };
        ShowDialog();
    }
}
