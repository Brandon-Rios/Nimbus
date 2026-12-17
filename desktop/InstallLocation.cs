using Microsoft.Win32;
using System.Diagnostics;
using System.Security.AccessControl;
using System.Security.Principal;

namespace NimbusDesktop;

static partial class Installer
{
    const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Nimbus";
    static RegistryKey Hive(bool machine) => machine ? Registry.LocalMachine : Registry.CurrentUser;
    static string Folder(Environment.SpecialFolder folder) => Environment.GetFolderPath(folder);
    public static bool Machine { get; private set; }
    public static string InstallDir { get; private set; }
    public static string InstalledExe => Path.Combine(InstallDir, "Nimbus.exe");
    static string StartMenuLink => Path.Combine(Folder(Machine ? Environment.SpecialFolder.CommonPrograms : Environment.SpecialFolder.Programs), "Nimbus.lnk");
    static string DesktopLink => Path.Combine(Folder(Machine ? Environment.SpecialFolder.CommonDesktopDirectory : Environment.SpecialFolder.DesktopDirectory), "Nimbus.lnk");
    static bool Elevated => new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator);
    static bool Same(string a, string b) => string.Equals(a, b, StringComparison.OrdinalIgnoreCase);
    public static string DefaultDir(bool machine) => machine
        ? Path.Combine(Folder(Environment.SpecialFolder.ProgramFiles), "Nimbus")
        : Path.Combine(Folder(Environment.SpecialFolder.LocalApplicationData), "Programs", "Nimbus");

    public static string Registered(bool machine)
    {
        using var key = Hive(machine).OpenSubKey(UninstallKey);
        var dir = key?.GetValue("InstallLocation") as string;
        return !string.IsNullOrEmpty(dir) && File.Exists(Path.Combine(dir, "Nimbus.exe")) ? dir : null;
    }

    public static void Choose(bool machine, string dir)
    {
        Machine = machine;
        InstallDir = Path.TrimEndingDirectorySeparator(Path.GetFullPath(dir));
    }

    public static bool IsInstalledCopy => InstallDir != null && Same(Environment.ProcessPath, InstalledExe);

    public static bool HandleSetup(string[] args)
    {
        if (args.Length == 3 && args[0] == "--machine-install")
        {
            Environment.ExitCode = 1;
            try
            {
                if (!Elevated) throw new UnauthorizedAccessException("Administrator approval is required.");
                Choose(true, args[1]);
                InstallFiles(null);
                FinishInstall(args[2] == "shortcut");
                Environment.ExitCode = 0;
            }
            catch (Exception ex) { MessageBox.Show(ex.Message, "Nimbus setup"); }
            return true;
        }

        var user = Registered(false);
        var shared = Registered(true);
        foreach (bool machine in new[] { true, false })
        {
            var dir = machine ? shared : user;
            if (dir == null) continue;
            Choose(machine, dir);
            if (!IsInstalledCopy) continue;
            if (!args.Contains("--uninstall")) return false;
            try
            {
                if (machine && !Elevated)
                    Process.Start(new ProcessStartInfo(InstalledExe, "--uninstall") { UseShellExecute = true, Verb = "runas" });
                else Uninstall();
            }
            catch (Exception e) { MessageBox.Show(e.Message, "Nimbus uninstall"); }
            return true;
        }
        if (args.Contains("--uninstall")) return true;
        Choose(user == null, user ?? shared ?? DefaultDir(true));
        using var setup = new Welcome("Nimbus Setup");
        setup.Install(user != null || shared != null);
        return true;
    }

    public static async Task Apply(bool shortcut, IProgress<int> progress)
    {
        var previous = Registered(false);
        if (Machine && previous != null && Same(previous, InstallDir))
            throw new IOException("Select a different location for the shared installation.");
        if (Machine && !Elevated)
        {
            var start = new ProcessStartInfo(Environment.ProcessPath) { UseShellExecute = true, Verb = "runas" };
            start.ArgumentList.Add("--machine-install");
            start.ArgumentList.Add(InstallDir);
            start.ArgumentList.Add(shortcut ? "shortcut" : "none");
            using var helper = Process.Start(start);
            await helper.WaitForExitAsync();
            if (helper.ExitCode != 0) throw new IOException("The shared installation did not finish.");
        }
        else
        {
            await Task.Run(() => InstallFiles(progress));
            FinishInstall(shortcut);
        }
        // Retire the old per-user installation only after the new one is registered.
        if (previous != null && !Same(previous, InstallDir))
        {
            var target = InstallDir;
            var all = Machine;
            try
            {
                Choose(false, previous);
                RemoveFiles(removeRegistration: all);
            }
            finally { Choose(all, target); }
        }
        using var run = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true);
        if (run?.GetValue("Nimbus") != null) run.SetValue("Nimbus", $"\"{InstalledExe}\" --minimized");
    }

    static void PrepareFolder()
    {
        var dir = new DirectoryInfo(InstallDir);
        if (!Same(dir.Name, "Nimbus") || dir.Parent == null || new DriveInfo(dir.Root.FullName).DriveType != DriveType.Fixed)
            throw new IOException("Choose a Nimbus folder on a local fixed drive.");
        for (var item = dir; item != null; item = item.Parent)
            if (item.Exists && item.Attributes.HasFlag(FileAttributes.ReparsePoint))
                throw new IOException("Choose a folder without symbolic links or junctions.");
        var existing = Registered(Machine);
        if (!Machine && Same(InstallDir, Registered(true)))
            throw new IOException("Select a different folder for your personal installation.");
        if (Machine && existing != null && !Same(existing, InstallDir))
            throw new IOException("Uninstall the shared copy before changing its location.");
        if (dir.Exists && !Same(existing, InstallDir) && dir.EnumerateFileSystemInfos().Any())
            throw new IOException("Choose an empty folder for Nimbus.");
        if (Machine && !Same(existing, InstallDir))
        {
            if (dir.Exists) throw new IOException("Choose a parent directory without an existing Nimbus folder.");
            var acl = new DirectorySecurity();
            acl.SetSecurityDescriptorSddlForm("D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;GRGX;;;BU)");
            dir.Create(acl);
        }
        else dir.Create();
    }
}
