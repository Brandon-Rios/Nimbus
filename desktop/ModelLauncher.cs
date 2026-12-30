using System.ComponentModel;
using System.Diagnostics;
using System.Net;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;

namespace NimbusDesktop;

// Only the Windows user chooses the command. No paths, arguments or PIDs come from the network.
public sealed class ModelLauncher
{
    public string FileName { get; set; } = "";
    public string Arguments { get; set; } = "";
    public string DirectoryName { get; set; } = "";
    public string Link { get; set; } = "";
    public string Group { get; set; } = "";
    static string Identity(Config cfg) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(cfg.Server + "\n" + cfg.Token)));

    public static void Choose(Form owner, Config cfg)
    {
        if (string.IsNullOrEmpty(cfg.Token))
        {
            MessageBox.Show(owner, "Link this PC to Nimbus first.", "PolyStrata");
            return;
        }
        if (cfg.Model?.Running == true)
        {
            MessageBox.Show(owner, "Stop the managed model before changing its launcher.", "PolyStrata");
            return;
        }
        if (cfg.Model != null && cfg.Model.Link == Identity(cfg))
        {
            var choice = MessageBox.Show(owner, "Change your PolyStrata launcher?\n\nYes chooses a new launcher. No turns off remote control. Cancel keeps the current launcher.",
                "PolyStrata", MessageBoxButtons.YesNoCancel);
            if (choice == DialogResult.Cancel) return;
            if (choice == DialogResult.No) { cfg.Model = null; cfg.Save(); return; }
        }
        using var picker = new OpenFileDialog {
            Title = "Choose your PolyStrata launcher", Filter = "Windows launcher|*.lnk;*.bat;*.cmd;*.exe",
            DereferenceLinks = false, CheckFileExists = true, RestoreDirectory = true
        };
        if (picker.ShowDialog(owner) != DialogResult.OK) return;
        var model = new ModelLauncher { FileName = picker.FileName, Link = Identity(cfg), Group = "Local\\NimbusModel-" + Guid.NewGuid().ToString("N") };
        if (Path.GetExtension(model.FileName).Equals(".lnk", StringComparison.OrdinalIgnoreCase))
        {
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            dynamic shortcut = shell.CreateShortcut(model.FileName);
            model.FileName = shortcut.TargetPath;
            model.Arguments = shortcut.Arguments;
            model.DirectoryName = shortcut.WorkingDirectory;
        }
        if (!File.Exists(model.FileName) || new Uri(model.FileName).IsUnc ||
            Path.GetExtension(model.FileName).ToLowerInvariant() is not (".exe" or ".bat" or ".cmd"))
            throw new IOException("Choose a local PolyStrata executable, batch file or shortcut to one.");
        if (string.IsNullOrWhiteSpace(model.DirectoryName)) model.DirectoryName = Path.GetDirectoryName(model.FileName);
        if (MessageBox.Show(owner, $"Allow signed-in users of {cfg.Server} to start and stop this PolyStrata launcher while PC access is on?\n\n{model.FileName}\n{model.Arguments}\n\nOnly choose a launcher you trust. Stop ends its whole process tree.",
            "Allow model control", MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
        cfg.Model = model;
        cfg.Save();
        MessageBox.Show(owner, "In Settings → Local model host, choose this PC. It may take up to 30 seconds to appear.", "PolyStrata");
    }

    public static string State(Config cfg)
    {
        var model = cfg.Model;
        return model == null || model.Link != Identity(cfg) ? "setup" : model.Running ? "running" : "ready";
    }

    public static JsonObject Control(Config cfg, string action, string host)
    {
        var model = cfg.Model;
        if (model == null || cfg.PcPaused || string.IsNullOrEmpty(cfg.Token) || model.Link != Identity(cfg))
            throw new InvalidOperationException("Choose a PolyStrata launcher on the linked PC: Settings → Your PC in the Nimbus app.");
        bool matches = Environment.MachineName.Equals(host, StringComparison.OrdinalIgnoreCase)
            || (IPAddress.TryParse(host, out var ip) && !IPAddress.IsLoopback(ip) &&
                NetworkInterface.GetAllNetworkInterfaces().Any(n => n.GetIPProperties().UnicastAddresses.Any(a => a.Address.Equals(ip))));
        if (!matches) throw new InvalidOperationException("The saved model address does not match this PC. Use its LAN IP or Windows computer name.");
        if (action == "start") model.Start();
        else if (action == "stop") model.Stop();
        else throw new InvalidOperationException("Unknown model action.");
        return new JsonObject { ["state"] = model.Running ? "running" : "ready" };
    }

    // A named job isolates the launcher and its children from other apps and model sessions.
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateJobObject(IntPtr attr, string name);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr OpenJobObject(uint access, bool inherit, string name);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool TerminateJobObject(IntPtr job, uint code);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool QueryInformationJobObject(IntPtr job, int kind, out Accounting data, int length, IntPtr used);
    [StructLayout(LayoutKind.Sequential)]
    struct Accounting { public long user, kernel, periodUser, periodKernel; public uint faults, total, active, terminated; }

    bool Running {
        get {
            var job = OpenJobObject(4, false, Group);
            if (job == IntPtr.Zero) return false;
            try { return QueryInformationJobObject(job, 1, out var info, Marshal.SizeOf<Accounting>(), IntPtr.Zero) && info.active > 0; }
            finally { CloseHandle(job); }
        }
    }

    // Keep a handle while the app runs. Closing it does not terminate the user's model.
    [System.Text.Json.Serialization.JsonIgnore] IntPtr owned;
    void Start()
    {
        if (Running) throw new InvalidOperationException("PolyStrata is already running under Nimbus.");
        if (owned != IntPtr.Zero) CloseHandle(owned);
        owned = CreateJobObject(IntPtr.Zero, Group);
        if (owned == IntPtr.Zero) throw new Win32Exception();
        var start = new ProcessStartInfo(FileName, Arguments) { UseShellExecute = false, WorkingDirectory = DirectoryName };
        if (!Path.GetExtension(FileName).Equals(".exe", StringComparison.OrdinalIgnoreCase))
        {
            start.FileName = Path.Combine(Environment.SystemDirectory, "cmd.exe");
            start.Environment["NIMBUS_MODEL_LAUNCHER"] = FileName;
            start.Arguments = "/d /v:off /s /c \"\"%NIMBUS_MODEL_LAUNCHER%\" " + Arguments + "\"";
        }
        using var process = Process.Start(start);
        if (!AssignProcessToJobObject(owned, process.Handle))
        {
            var failure = new Win32Exception();
            if (!process.HasExited) process.Kill(true);
            throw new IOException("Windows could not track the launcher. " + failure.Message);
        }
    }
    void Stop()
    {
        if (!Running) throw new InvalidOperationException("No Nimbus-managed model is running.");
        var job = OpenJobObject(8, false, Group);
        if (job == IntPtr.Zero) throw new Win32Exception();
        try { if (!TerminateJobObject(job, 1)) throw new Win32Exception(); }
        finally { CloseHandle(job); }
    }
}
