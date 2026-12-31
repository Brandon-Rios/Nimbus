using System.IO.Compression;
using System.Diagnostics;
using Microsoft.Win32;

namespace NimbusDesktop;

static partial class Installer
{
    internal static void InstallFiles(IProgress<int> progress)
    {
        PrepareFolder();
        progress?.Report(5);
        var installRoot = Path.GetFullPath(InstallDir).TrimEnd('\\') + "\\";
        foreach (var p in Process.GetProcesses())
        {
            if (p.Id == Environment.ProcessId) continue;
            var path = SafePath(p);
            if (string.Equals(path, InstalledExe, StringComparison.OrdinalIgnoreCase)
                || path.StartsWith(installRoot, StringComparison.OrdinalIgnoreCase) && !string.Equals(path, Environment.ProcessPath, StringComparison.OrdinalIgnoreCase))
                End(p);
        }
        Directory.CreateDirectory(InstallDir);
        File.Copy(Environment.ProcessPath, InstalledExe, true);
        progress?.Report(32);
        ExtractSolo(InstallDir, progress);
        File.WriteAllText(RuntimeStamp, Updater.Current);
    }
    // Which version the Node and server files next to the app are from.
    static string RuntimeStamp => Path.Combine(InstallDir, "runtime-version.txt");
    internal static void RefreshRuntime()
    {
        try
        {
            if (File.Exists(RuntimeStamp) && File.ReadAllText(RuntimeStamp) == Updater.Current) return;
            ExtractSolo(InstallDir); File.WriteAllText(RuntimeStamp, Updater.Current);
        }
        catch { } // the older files keep working; tried again at the next start
    }

    // Ends a program and what it started. Setup opened by Nimbus itself (an update) is one of those, and .NET then refuses
    // to end the whole tree; ending only that program is enough to replace its file.
    static void End(Process p)
    {
        try { try { p.Kill(true); } catch (InvalidOperationException) when (!p.HasExited) { p.Kill(); } p.WaitForExit(5000); } catch { }
    }

    static string IconPath => Path.Combine(InstallDir, "Nimbus-Glacier.ico");

    internal static void FinishInstall(bool addShortcut)
    {
        using (var icon = typeof(Installer).Assembly.GetManifestResourceStream("NimbusDesktop.nimbus.ico"))
        using (var file = File.Create(IconPath)) icon.CopyTo(file);
        Shortcut(StartMenuLink, InstalledExe, "");
        Shortcut(StartMenuLink.Replace("Nimbus.lnk", "Nimbus Setup.lnk"), InstalledExe, "--setup");
        if (addShortcut || File.Exists(DesktopLink)) Shortcut(DesktopLink, InstalledExe, "");
        using (var k = Hive(Machine).CreateSubKey(UninstallKey))
        {
            var v = typeof(Installer).Assembly.GetName().Version;
            k.SetValue("DisplayName", "Nimbus");
            k.SetValue("DisplayVersion", $"{v.Major}.{v.Minor}.{v.Build}");
            k.SetValue("Publisher", "Nimbus");
            k.SetValue("DisplayIcon", IconPath);
            k.SetValue("InstallLocation", InstallDir);
            k.SetValue("UninstallString", $"\"{InstalledExe}\" --uninstall");
            k.SetValue("NoModify", 1); k.SetValue("NoRepair", 1);
            k.SetValue("EstimatedSize", (int)(new FileInfo(InstalledExe).Length / 1024));
        }
        // Tell Explorer to refresh the executable and shortcut icons after an upgrade.
        SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero);
    }

    [System.Runtime.InteropServices.DllImport("shell32.dll")]
    static extern void SHChangeNotify(int action, uint flags, IntPtr item1, IntPtr item2);

    // The bundled Node and Nimbus server (solo.zip, built by build.sh) go next to the app. Replaced on every update.
    internal static void ExtractSolo(string target, IProgress<int> progress = null)
    {
        using var s = typeof(Installer).Assembly.GetManifestResourceStream("solo.zip");
        if (s == null) throw new InvalidDataException("Missing Nimbus runtime.");
        using var zip = new System.IO.Compression.ZipArchive(s, System.IO.Compression.ZipArchiveMode.Read);
        int index = 0;
        foreach (var e in zip.Entries)
        {
            progress?.Report(32 + 65 * ++index / zip.Entries.Count);
            if (string.IsNullOrEmpty(e.Name)) continue;
            var dest = Path.Combine(target, e.FullName);
            Directory.CreateDirectory(Path.GetDirectoryName(dest));
            // Windows can hold a just-closed file for a moment; retry before giving up.
            for (var tries = 0; ; tries++)
            {
                try { e.ExtractToFile(dest, true); break; }
                catch (IOException) when (tries < 10) { System.Threading.Thread.Sleep(500); }
            }
        }
    }

    static void RemoveFiles(bool removeRegistration = true, IProgress<int> progress = null)
    {
        foreach (var p in Process.GetProcessesByName("Nimbus"))
            if (p.Id != Environment.ProcessId && Same(SafePath(p), InstalledExe))
                End(p);
        if (removeRegistration)
            foreach (var f in new[] { StartMenuLink, DesktopLink, StartMenuLink.Replace("Nimbus.lnk", "Nimbus Setup.lnk") })
                File.Delete(f);
        // Delete only files belonging to this package. Never recursively remove a chosen directory.
        using var stream = typeof(Installer).Assembly.GetManifestResourceStream("solo.zip");
        using var zip = new ZipArchive(stream, ZipArchiveMode.Read);
        var dirs = new HashSet<string>();
        int removed = 0;
        foreach (var entry in zip.Entries)
        {
            if (entry.Name == "") continue;
            var file = Path.Combine(InstallDir, entry.FullName);
            if (File.Exists(file)) File.Delete(file);
            progress?.Report(10 + 80 * ++removed / zip.Entries.Count);
            for (var parent = Path.GetDirectoryName(file); parent != null && !Same(parent, InstallDir); parent = Path.GetDirectoryName(parent))
                dirs.Add(parent);
        }
        foreach (var d in dirs.OrderByDescending(d => d.Length))
            if (Directory.Exists(d) && !Directory.EnumerateFileSystemEntries(d).Any()) Directory.Delete(d);
        File.Delete(IconPath); File.Delete(RuntimeStamp); File.Delete(InstalledExe + ".new");
        foreach (var f in Directory.GetFiles(InstallDir, "Nimbus.old*.exe")) File.Delete(f);
        if (IsInstalledCopy)
        {
            // Windows holds the running image open. Use a fixed command and pass paths as data.
            var cleanup = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "cmd.exe"),
                "/d /v:off /c ping.exe 127.0.0.1 -n 4 >nul & del /q \"%NIMBUS_REMOVE_EXE%\" & rd \"%NIMBUS_REMOVE_DIR%\"")
                { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Environment.SystemDirectory };
            cleanup.Environment["NIMBUS_REMOVE_EXE"] = InstalledExe;
            cleanup.Environment["NIMBUS_REMOVE_DIR"] = InstallDir;
            // Wait until the completion page closes before asking Windows to remove the running file.
            AppDomain.CurrentDomain.ProcessExit += (_, _) => Process.Start(cleanup);
        }
        else
        {
            File.Delete(InstalledExe);
            if (!Directory.EnumerateFileSystemEntries(InstallDir).Any()) Directory.Delete(InstallDir);
        }
        if (removeRegistration) Hive(Machine).DeleteSubKeyTree(UninstallKey, false);
    }

    static void Uninstall()
    {
        using var wizard = new Welcome("Uninstall Nimbus");
        wizard.Uninstall();
    }

    public static void UninstallFiles(IProgress<int> progress)
    {
        progress.Report(5);
        using var run = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true);
        if (run?.GetValue("Nimbus") is string value && value.Contains(InstalledExe, StringComparison.OrdinalIgnoreCase))
            run.DeleteValue("Nimbus", false);
        RemoveFiles(progress: progress);
        SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero);
    }

    public static void UpdateVersion(string v)
    {
        try { using var k = Hive(Machine).OpenSubKey(UninstallKey, true); k?.SetValue("DisplayVersion", v); } catch { }
    }

    static string SafePath(Process p) { try { return p.MainModule?.FileName ?? ""; } catch { return ""; } }

    // Shortcuts you pinned or copied yourself still open the old place after a move.
    static void Repoint(string from)
    {
        var pinned = Path.Combine(Folder(Environment.SpecialFolder.ApplicationData), @"Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar");
        foreach (var dir in new[] { pinned, Folder(Environment.SpecialFolder.DesktopDirectory) })
            try
            {
                dynamic sh = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
                foreach (var link in Directory.GetFiles(dir, "*.lnk"))
                {
                    dynamic s = sh.CreateShortcut(link);
                    if (Same((string)s.TargetPath, from)) Shortcut(link, InstalledExe, (string)s.Arguments);
                }
            }
            catch { }
    }

    static void Shortcut(string link, string target, string args)
    {
        var t = Type.GetTypeFromProgID("WScript.Shell");
        dynamic sh = Activator.CreateInstance(t);
        dynamic s = sh.CreateShortcut(link);
        s.TargetPath = target; s.Arguments = args; s.WorkingDirectory = Path.GetDirectoryName(target); s.IconLocation = IconPath + ",0"; s.Description = "Nimbus";
        s.Save();
    }
}
