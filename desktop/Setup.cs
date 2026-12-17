using System.Diagnostics;

namespace NimbusDesktop;

static class Setup
{
    public static bool Choose(Config cfg)
    {
        using var window = new Form {
            Text = "Welcome to Nimbus", Icon = MainForm.AppIcon, StartPosition = FormStartPosition.CenterScreen,
            ClientSize = new Size(510, 376), FormBorderStyle = FormBorderStyle.FixedDialog,
            MaximizeBox = false, BackColor = Color.FromArgb(242,246,252), ForeColor = Color.FromArgb(22,40,67)
        };
        window.Controls.Add(new Label { Text = "Where should Nimbus run?", Left = 24, Top = 22,
            AutoSize = true, Font = new Font("Segoe UI", 19, FontStyle.Bold) });
        void Option(int y, string title, string detail, Action action)
        {
            var button = new Button { Left = 24, Width = 462, Top = y, Height = 86, FlatStyle = FlatStyle.Flat,
                BackColor = Color.White, TextAlign = ContentAlignment.MiddleLeft, Padding = new Padding(14,0,0,0),
                Font = new Font("Segoe UI", 11), Text = title + "\n" + detail };
            button.FlatAppearance.BorderColor = Color.FromArgb(193,210,235);
            button.FlatAppearance.MouseOverBackColor = Color.FromArgb(225,238,255);
            button.Click += (_, _) => {
                try { action(); }
                catch (Exception e) { MessageBox.Show(window, e.Message, "Nimbus setup"); }
            };
            window.Controls.Add(button);
        }
        void Select(string address, bool solo)
        {
            if (cfg.Server != address)
            {
                cfg.Token = "";
                cfg.Folders.Clear();
                cfg.AskedLink = false;
            }
            cfg.Solo = solo;
            cfg.Server = address;
            cfg.Save();
            window.DialogResult = DialogResult.OK;
        }
        Option(70, "Solo", "Keep this workspace on my PC while Nimbus is open.", () => Select(Solo.Url, true));
        Option(166, "Server", "Install or update an always-on service. Requires admin.", () => {
            using var process = Process.Start(new ProcessStartInfo(Environment.ProcessPath, "--install-server")
                { UseShellExecute = true, Verb = "runas" });
            process.WaitForExit();
            if (process.ExitCode == 0) Select("https://localhost:8443", false);
        });
        Option(262, "Client", "Connect to a Nimbus server on my network or VPN.", () => {
            var input = Prompt.Ask("Connect to Nimbus", "Enter the server address, e.g. https://nimbus.local:8443", cfg.Solo ? "" : cfg.Server)?.Trim();
            if (string.IsNullOrEmpty(input)) return;
            if (!input.Contains("://")) input = "https://" + input;
            if (!Uri.TryCreate(input, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https")
                || uri.UserInfo != "" || uri.PathAndQuery != "/" || uri.Fragment != "" || uri.Port == 0)
                throw new ArgumentException("Enter an HTTP or HTTPS server address without a path.");
            Select(uri.GetLeftPart(UriPartial.Authority), false);
        });
        return window.ShowDialog() == DialogResult.OK;
    }
}
