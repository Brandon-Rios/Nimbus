using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;

namespace NimbusDesktop;

// The "a bot wants to…" prompt, styled like Nimbus (dark card, pill buttons) instead of a Windows message box.
// Returns the index of the button clicked, or -1 when closed (Esc / X counts as the last, safest choice).
public class AskDialog : Form
{
    static readonly Color Bg = Color.FromArgb(24, 24, 24), Card = Color.FromArgb(38, 38, 38), Line = Color.FromArgb(58, 58, 58),
        Text1 = Color.FromArgb(236, 236, 236), Text2 = Color.FromArgb(160, 160, 160), Accent = Color.FromArgb(245, 196, 66);
    public int Choice { get; private set; } = -1;

    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int v, int size);

    public AskDialog(string who, string action, string detail, string note, string[] buttons, bool warn)
    {
        Text = "Nimbus · your PC"; Icon = MainForm.AppIcon; BackColor = Bg; ForeColor = Text1;
        FormBorderStyle = FormBorderStyle.FixedSingle; MaximizeBox = MinimizeBox = false; ShowInTaskbar = true; TopMost = true;
        StartPosition = FormStartPosition.CenterScreen; Font = new Font("Segoe UI", 10f); AutoScaleMode = AutoScaleMode.Dpi;
        KeyPreview = true; KeyDown += (_, e) => { if (e.KeyCode == Keys.Escape) { Choice = buttons.Length - 1; Close(); } };
        const int W = 460, pad = 22;
        ClientSize = new Size(W, 100);

        var badge = new Label { Left = pad, Top = pad, Width = 36, Height = 36, BackColor = Color.Transparent };
        badge.Paint += (_, e) =>
        {
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            using var b = new SolidBrush(warn ? Color.FromArgb(70, 245, 196, 66) : Color.FromArgb(60, 120, 160, 255));
            e.Graphics.FillEllipse(b, 0, 0, 35, 35);
            TextRenderer.DrawText(e.Graphics, warn ? "!" : "?", new Font("Segoe UI Semibold", 14f), new Rectangle(0, 0, 36, 36), warn ? Accent : Color.FromArgb(150, 185, 255), TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
        };
        var whoL = new Label { Left = pad + 48, Top = pad - 2, Width = W - pad * 2 - 48, AutoSize = false, Height = 22, Text = who, Font = new Font("Segoe UI Semibold", 11f), ForeColor = Text1 };
        var actL = new Label { Left = pad + 48, Top = pad + 20, Width = W - pad * 2 - 48, Height = 20, Text = action, ForeColor = Text2 };
        Controls.AddRange(new Control[] { badge, whoL, actL });
        int y = pad + 54;

        if (!string.IsNullOrEmpty(detail))
        {
            var box = new TextBox
            {
                Multiline = true, ReadOnly = true, BorderStyle = BorderStyle.None, BackColor = Card, ForeColor = Text1, Text = detail.Replace("\r\n", "\n").Replace("\n", "\r\n"),
                Font = new Font("Cascadia Mono", 9.5f), Left = pad + 12, Top = y + 10, Width = W - pad * 2 - 24, TabStop = false, WordWrap = true,
            };
            var lines = Math.Min(10, Math.Max(1, TextRenderer.MeasureText(detail, box.Font, new Size(box.Width, 2000), TextFormatFlags.WordBreak).Height / box.Font.Height));
            box.Height = lines * box.Font.Height + 4;
            if (lines >= 10) box.ScrollBars = ScrollBars.Vertical;
            var frame = new Panel { Left = pad, Top = y, Width = W - pad * 2, Height = box.Height + 20, BackColor = Card };
            frame.Paint += (_, e) => { using var p = new Pen(Line); e.Graphics.DrawRectangle(p, 0, 0, frame.Width - 1, frame.Height - 1); };
            Controls.Add(box); Controls.Add(frame); box.BringToFront();
            y += frame.Height + 12;
        }
        if (!string.IsNullOrEmpty(note))
        {
            var n = new Label { Left = pad, Top = y, Width = W - pad * 2, ForeColor = Text2, Text = note, Font = new Font("Segoe UI", 9f) };
            n.Height = TextRenderer.MeasureText(note, n.Font, new Size(n.Width, 500), TextFormatFlags.WordBreak).Height + 4;
            Controls.Add(n); y += n.Height + 8;
        }

        y += 8; int x = W - pad;
        for (int i = buttons.Length - 1; i >= 0; i--)
        {
            int idx = i; bool primary = i == 0;
            var b = new PillButton(buttons[i], primary) { Top = y };
            b.Left = x - b.Width; x = b.Left - 8;
            b.Click += (_, _) => { Choice = idx; Close(); };
            Controls.Add(b);
            if (primary) AcceptButton = null; // no Enter-to-allow: approving should be a deliberate click
        }
        ClientSize = new Size(W, y + 36 + pad);
        HandleCreated += (_, _) => { int on = 1; DwmSetWindowAttribute(Handle, 20, ref on, 4); }; // dark title bar
        Shown += (_, _) => { Activate(); Controls.OfType<PillButton>().Last().Focus(); };
    }

    public static int Ask(string who, string action, string detail, string note, string[] buttons, bool warn)
    {
        using var d = new AskDialog(who, action, detail, note, buttons, warn);
        d.ShowDialog();
        return d.Choice < 0 ? buttons.Length - 1 : d.Choice;
    }

    class PillButton : Button
    {
        readonly bool primary;
        public PillButton(string text, bool primary)
        {
            this.primary = primary; Text = text; Height = 36; FlatStyle = FlatStyle.Flat; FlatAppearance.BorderSize = 0;
            Font = new Font("Segoe UI Semibold", 9.5f); Cursor = Cursors.Hand;
            Width = TextRenderer.MeasureText(text, Font).Width + 36;
            BackColor = Bg; SetStyle(ControlStyles.SupportsTransparentBackColor, true);
        }
        bool hover;
        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics; g.SmoothingMode = SmoothingMode.AntiAlias; g.Clear(Bg);
            var fill = primary ? (hover ? Color.FromArgb(255, 255, 255) : Color.FromArgb(232, 232, 232)) : (hover ? Color.FromArgb(62, 62, 62) : Color.FromArgb(46, 46, 46));
            using var path = new GraphicsPath(); int r = Height - 1;
            path.AddArc(0, 0, r, r, 90, 180); path.AddArc(Width - r - 1, 0, r, r, 270, 180); path.CloseFigure();
            using var b = new SolidBrush(fill); g.FillPath(b, path);
            if (Focused) { using var p = new Pen(Color.FromArgb(120, 150, 185, 255), 1.5f); g.DrawPath(p, path); }
            TextRenderer.DrawText(g, Text, Font, ClientRectangle, primary ? Color.FromArgb(20, 20, 20) : Text1, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
        }
    }
}
