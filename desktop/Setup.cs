using System.Diagnostics;
using System.Reflection;

namespace NimbusDesktop;

static class Setup
{
    public static string DownloadOrigin => typeof(Setup).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>()
            .FirstOrDefault(a => a.Key == "NimbusOrigin")?.Value ?? "";

    public static bool Choose(Config cfg)
    {
        using var window = new Welcome("Nimbus Setup");
        window.Copy("Choose your mode", 32, 58, 22, true);
        window.Copy("You can change this later in Nimbus Setup.", 93, 36, 10);
        void Option(int y, string title, string detail, Action action)
        {
            var button = window.ActionButton(title + "\n" + detail, 310, y, 407, false, 86);
            button.TextAlign = ContentAlignment.MiddleLeft;
            button.Padding = new Padding(12, 0, 0, 0);
            button.Click += (_, _) => {
                try { action(); }
                catch (Exception e) { MessageBox.Show(window, e.Message, "Nimbus setup"); }
            };
        }
        void Select(string address, bool solo)
        {
            if (cfg.Server != address)
            {
                cfg.Token = "";
                cfg.Folders.Clear();
                cfg.Commands?.Clear();
                cfg.AskedLink = false;
            }
            cfg.Solo = solo;
            cfg.Server = address;
            cfg.Save();
            window.DialogResult = DialogResult.OK;
        }
        Option(136, "Solo", "Keep this workspace on my PC while Nimbus is open.", () => Select(Solo.Url, true));
        Option(232, "Server", "Install or update an always-on service. Requires admin.", () => {
            using var process = Process.Start(new ProcessStartInfo(Environment.ProcessPath, "--install-server")
                { UseShellExecute = true, Verb = "runas" });
            process.WaitForExit();
            if (process.ExitCode == 0) Select("https://localhost:8443", false);
        });
        // A suggestion only. Never switch servers silently or carry PC permissions to a new address.
        var hint = DownloadOrigin;
        var initial = !cfg.Solo && !string.IsNullOrEmpty(cfg.Server) ? cfg.Server : hint;
        Option(328, "Client", initial.Length is > 0 and < 44 ? initial : "Connect to a Nimbus server on my network or VPN.", () => {
            var next = ServerDialog.Ask(window, cfg, initial);
            if (next != null) Select(next, false);
        });
        return window.ShowDialog() == DialogResult.OK;
    }
}
