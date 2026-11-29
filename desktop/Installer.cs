using System.IO.Compression;
using System.Diagnostics;
using Microsoft.Win32;

namespace NimbusDesktop;

// Per-user install, no admin needed (like Slack or Discord): NimbusSetup.exe copies itself to
// %LOCALAPPDATA%\Programs\Nimbus\Nimbus.exe, adds Start menu and desktop shortcuts and an entry in
// Settings -> Apps (with Uninstall), then starts the installed copy. Running a newer setup updates it.
static class Installer
{
    public static readonly string InstallDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Nimbus");
    public static readonly string InstalledExe = Path.Combine(InstallDir, "Nimbus.exe");
    const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Nimbus";
    static string StartMenuLink => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Nimbus.lnk");
    static string DesktopLink => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Nimbus.lnk");

    public static bool IsInstalledCopy => string.Equals(Path.GetFullPath(Environment.ProcessPath ?? ""), Path.GetFullPath(InstalledExe), StringComparison.OrdinalIgnoreCase);

    // Returns true when this run should stop (setup handed over to the installed app, or was cancelled).
    public static bool InstallIfNeeded()
    {
        if (IsInstalledCopy) return false;
        var updating = File.Exists(InstalledExe);
        var ask = updating ? "Update Nimbus on this PC to the version in this download?" : "Install Nimbus on this PC?\n\nIt installs for your Windows account only (no admin needed), with Start menu and desktop shortcuts. You can remove it in Settings → Apps.";
        if (MessageBox.Show(ask, updating ? "Update Nimbus" : "Install Nimbus", MessageBoxButtons.OKCancel, MessageBoxIcon.Information) != DialogResult.OK) return true;
        try
        {
            // Close every running Nimbus, including an older copy started from Downloads: it holds the
            // single-instance lock, so the new version would otherwise just bring the old window forward.
            foreach (var p in Process.GetProcesses())
                if (p.Id != Environment.ProcessId && (p.ProcessName.StartsWith("Nimbus", StringComparison.OrdinalIgnoreCase) && !p.ProcessName.StartsWith("NimbusSetup", StringComparison.OrdinalIgnoreCase) || string.Equals(SafePath(p), InstalledExe, StringComparison.OrdinalIgnoreCase)))
                    try { p.Kill(); p.WaitForExit(5000); } catch { }
            Directory.CreateDirectory(InstallDir);
            File.Copy(Environment.ProcessPath, InstalledExe, true);
            ExtractSolo();
            Shortcut(StartMenuLink, InstalledExe, "");
            if (!updating) Shortcut(DesktopLink, InstalledExe, "");
            using (var k = Registry.CurrentUser.CreateSubKey(UninstallKey))
            {
                var v = typeof(Installer).Assembly.GetName().Version;
                k.SetValue("DisplayName", "Nimbus");
                k.SetValue("DisplayVersion", $"{v.Major}.{v.Minor}.{v.Build}");
                k.SetValue("Publisher", "Nimbus");
                k.SetValue("DisplayIcon", InstalledExe);
                k.SetValue("InstallLocation", InstallDir);
                k.SetValue("UninstallString", $"\"{InstalledExe}\" --uninstall");
                k.SetValue("NoModify", 1); k.SetValue("NoRepair", 1);
                k.SetValue("EstimatedSize", (int)(new FileInfo(InstalledExe).Length / 1024));
            }
            // Keep "Start with Windows" pointing at the installed copy.
            using (var run = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true))
                if (run?.GetValue("Nimbus") != null) run.SetValue("Nimbus", $"\"{InstalledExe}\" --minimized");
            Process.Start(new ProcessStartInfo(InstalledExe) { UseShellExecute = true });
        }
        catch (Exception e)
        {
            MessageBox.Show("Couldn't install Nimbus: " + e.Message, "Nimbus", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
        return true;
    }

    // The bundled Node and Nimbus server (solo.zip, built by build.sh) go next to the app. Replaced on every update.
    static void ExtractSolo()
    {
        using var s = typeof(Installer).Assembly.GetManifestResourceStream("solo.zip");
        if (s == null) return;
        using var zip = new System.IO.Compression.ZipArchive(s, System.IO.Compression.ZipArchiveMode.Read);
        foreach (var e in zip.Entries)
        {
            if (string.IsNullOrEmpty(e.Name)) continue;
            var dest = Path.Combine(InstallDir, e.FullName);
            Directory.CreateDirectory(Path.GetDirectoryName(dest));
            e.ExtractToFile(dest, true);
        }
    }

    public static void Uninstall()
    {
        var solo = Config.Load().Solo;
        if (MessageBox.Show(solo ? "Remove Nimbus from this PC?\n\nNimbus runs on this PC, so its bots, chats and files kept here are deleted too." : "Remove Nimbus from this PC?\n\nThis also unlinks the PC from your bots here. Your chats stay on your Nimbus server.", "Uninstall Nimbus", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return;
        foreach (var p in Process.GetProcessesByName("Nimbus")) if (p.Id != Environment.ProcessId) try { p.Kill(); p.WaitForExit(5000); } catch { }
        foreach (var f in new[] { StartMenuLink, DesktopLink }) try { File.Delete(f); } catch { }
        try { Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, false); } catch { }
        try { using var run = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true); run?.DeleteValue("Nimbus", false); } catch { }
        try { Directory.Delete(Config.Dir, true); } catch { }
        try { Directory.Delete(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Nimbus"), true); } catch { }
        // The running exe can't delete itself; a short-lived cmd removes the folder once we exit.
        Process.Start(new ProcessStartInfo("cmd.exe", $"/c ping 127.0.0.1 -n 3 > nul & rmdir /s /q \"{InstallDir}\"") { CreateNoWindow = true, UseShellExecute = false });
        MessageBox.Show("Nimbus was removed.", "Nimbus");
    }

    public static void UpdateVersion(string v)
    {
        try { using var k = Registry.CurrentUser.OpenSubKey(UninstallKey, true); k?.SetValue("DisplayVersion", v); } catch { }
    }

    static string SafePath(Process p) { try { return p.MainModule?.FileName ?? ""; } catch { return ""; } }

    static void Shortcut(string link, string target, string args)
    {
        var t = Type.GetTypeFromProgID("WScript.Shell");
        dynamic sh = Activator.CreateInstance(t);
        dynamic s = sh.CreateShortcut(link);
        s.TargetPath = target; s.Arguments = args; s.WorkingDirectory = Path.GetDirectoryName(target); s.IconLocation = target + ",0"; s.Description = "Nimbus";
        s.Save();
    }
}
