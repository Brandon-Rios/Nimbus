using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;

namespace NimbusDesktop;

// Settings → Asset storage on this PC: connects the shared asset folder as a drive, and on a PC that runs the Nimbus
// server, picks the folder and shares it. Windows asks for the login itself, so Nimbus never sees a password.
static class AssetDrive
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    class NetResource { public int Scope, Type, DisplayType, Usage; public string LocalName, RemoteName, Comment, Provider; }
    [DllImport("mpr.dll", CharSet = CharSet.Unicode)] static extern int WNetAddConnection3(IntPtr owner, NetResource r, string password, string user, int flags);
    [DllImport("mpr.dll", CharSet = CharSet.Unicode)] static extern int WNetCancelConnection2(string name, int flags, bool force);
    [DllImport("mpr.dll", CharSet = CharSet.Unicode)] static extern int WNetGetConnection(string local, System.Text.StringBuilder remote, ref int length);
    const int Disk = 1, Remember = 1, Interactive = 8, Ask = 16, Cancelled = 1223;

    static string Letter(string s) => s.Length == 1 && char.ToUpperInvariant(s[0]) is >= 'D' and <= 'Z' and var c ? c + ":" : throw new Exception("Choose a drive letter");
    static string Remote(string drive) { var b = new System.Text.StringBuilder(600); var n = b.Capacity; return WNetGetConnection(drive, b, ref n) == 0 ? b.ToString() : null; }
    static bool Opens(string drive) { try { var t = Task.Run(() => Directory.Exists(drive + "\\") && Directory.EnumerateFileSystemEntries(drive + "\\").Take(1).Count() >= 0); return t.Wait(2500) && t.Result; } catch { return false; } }
    static bool Runs() { try { return System.ServiceProcess.ServiceController.GetServices().Any(s => s.ServiceName.Equals("NimbusServer", StringComparison.OrdinalIgnoreCase)); } catch { return false; } }
    static string HostOf(string server) { try { return new Uri(server).Host; } catch { return ""; } }
    static bool Here(string host) => host is "localhost" or "127.0.0.1" or "::1" or "[::1]" || host.Equals(Environment.MachineName, StringComparison.OrdinalIgnoreCase)
        || (System.Net.IPAddress.TryParse(host.Trim('[', ']'), out var ip) && System.Net.NetworkInformation.NetworkInterface.GetAllNetworkInterfaces().Any(n => n.GetIPProperties().UnicastAddresses.Any(a => a.Address.Equals(ip))));

    public static JsonObject State(Config cfg)
    {
        var mapped = new JsonArray(); var letters = new JsonArray(); var used = Environment.GetLogicalDrives().Select(d => char.ToUpperInvariant(d[0])).ToHashSet();
        for (var c = 'D'; c <= 'Z'; c++)
        {
            var at = Remote(c + ":"); // also a remembered drive that isn't connected now
            if (at != null && at.Equals(cfg.AssetShare, StringComparison.OrdinalIgnoreCase)) mapped.Add(new JsonObject { ["letter"] = c.ToString(), ["path"] = at, ["ok"] = Opens(c + ":") });
            if (at == null && !used.Contains(c)) letters.Add(c.ToString());
        }
        return new JsonObject { ["letters"] = letters, ["mapped"] = mapped, ["solo"] = cfg.Solo, ["local"] = cfg.Solo || Here(HostOf(cfg.Server)) };
    }

    // The address is shown and can be changed here, in a Windows dialog, because a page must not send this PC's login just anywhere.
    public static void Connect(Form owner, Config cfg, string letter, string name)
    {
        var drive = Letter(letter); if (name.Length is 0 or > 40 || !name.All(c => char.IsLetterOrDigit(c) || c is '-' or '_')) throw new Exception("That share name can't be used");
        if (Remote(drive) != null || Directory.Exists(drive + "\\")) throw new Exception($"Drive {drive} is already in use");
        var to = Prompt.Ask("Connect drive", "Address of the shared asset folder:", $"\\\\{HostOf(cfg.Server).Trim('[', ']')}\\{name}")?.Trim().TrimEnd('\\'); if (string.IsNullOrEmpty(to)) return;
        if (!System.Text.RegularExpressions.Regex.IsMatch(to, @"^\\\\[A-Za-z0-9][A-Za-z0-9.\-]{0,200}\\[^\\/:*?""<>|]{1,80}$")) throw new Exception("The address should look like \\\\server\\Assets");
        var e = WNetAddConnection3(owner.Handle, new NetResource { Type = Disk, LocalName = drive, RemoteName = to }, null, null, Remember | Interactive | Ask);
        if (e == Cancelled) return;
        if (e != 0) throw new Exception(e switch
        {
            53 or 67 or 51 or 64 or 1203 => $"Windows can't find {to}. Check that the folder is shared and that this PC is on the same network or VPN.",
            5 or 86 or 1326 => "The server didn't accept that login. Use the name and password you chose when you shared the folder.",
            1219 => "Windows is already connected to that server with another login. Disconnect it in File Explorer, then try again.",
            _ => $"Windows couldn't connect it: {new Win32Exception(e).Message}",
        });
        cfg.AssetShare = to; cfg.Save();
    }
    static string Ours(Config cfg, string letter) { var d = Letter(letter); return Remote(d) is string at && at.Equals(cfg.AssetShare, StringComparison.OrdinalIgnoreCase) ? d : throw new Exception("That drive isn't the asset folder"); }
    public static void Open(Config cfg, string letter) => Process.Start(new ProcessStartInfo("explorer.exe", Ours(cfg, letter) + "\\") { UseShellExecute = true })?.Dispose();
    public static void Disconnect(Config cfg, string letter)
    {
        var e = WNetCancelConnection2(Ours(cfg, letter), Remember, false);
        if (e != 0) throw new Exception(e is 2401 or 2404 ? "Files on that drive are still open. Close them, then try again." : new Win32Exception(e).Message);
    }

    // On the PC that runs Nimbus: choose the folder in Windows' own dialog. A server service gets access to it.
    public static async Task<JsonObject> Choose(Form owner, Config cfg)
    {
        if (!(cfg.Solo || Here(HostOf(cfg.Server)))) throw new Exception("Nimbus runs on another computer, so type the folder's path there");
        using var d = new FolderBrowserDialog { Description = "Where should your assets live?", UseDescriptionForTitle = true };
        if (d.ShowDialog(owner) != DialogResult.OK) return new JsonObject { ["path"] = "" }; var to = Path.GetFullPath(d.SelectedPath);
        if (Path.GetPathRoot(to).Equals(to, StringComparison.OrdinalIgnoreCase)) to = Path.Combine(to, "Assets");
        if (!cfg.Solo && Runs() && !new Uri(to).IsUnc)
        {
            Plain(to); if (AskDialog.Ask("Nimbus", "will let its server use this folder", to, "Windows asks for administrator approval.", ["Allow", "Cancel"], false) != 0) return new JsonObject { ["path"] = "" };
            await Elevated($"$ErrorActionPreference='Stop'; New-Item -ItemType Directory -Force -LiteralPath {Quote(to)} | Out-Null; icacls {Quote(to)} /grant {Quote(ServerHost.Account + ":(OI)(CI)M")} | Out-Null; exit $LASTEXITCODE");
        }
        return new JsonObject { ["path"] = to };
    }
    // Shares it as "Assets" with your own Windows account, on private networks. The page's path is only taken when that
    // folder really is the asset library, and you confirm it here and to Windows.
    public static async Task Share(Form owner, Config cfg, string path)
    {
        if (!Here(HostOf(cfg.Server))) throw new Exception("Do this on the PC that runs the Nimbus server"); Plain(path); var full = Path.GetFullPath(path);
        if (new Uri(full).IsUnc || !File.Exists(Path.Combine(full, ".nimbus", "library.json"))) throw new Exception("That isn't the asset folder of this Nimbus");
        if (AskDialog.Ask("Nimbus", "will share this folder on your home network", full, $"It is shared as “Assets”, only for your Windows account ({Environment.UserName}), and only on networks Windows calls private. Windows asks for administrator approval.", ["Share it", "Cancel"], false) != 0) return;
        var me = Quote(System.Security.Principal.WindowsIdentity.GetCurrent().Name);
        await Elevated($"$ErrorActionPreference='Stop'; $s=Get-SmbShare -Name Assets -ErrorAction SilentlyContinue; if ($s -and $s.Path -ne {Quote(full)}) {{ exit 3 }}; if (-not $s) {{ New-SmbShare -Name Assets -Path {Quote(full)} -ChangeAccess {me} -Description 'Nimbus asset library' | Out-Null }}; " +
            "if (-not (Get-NetFirewallRule -Name NimbusAssets -ErrorAction SilentlyContinue)) { New-NetFirewallRule -Name NimbusAssets -DisplayName 'Nimbus asset folder' -Direction Inbound -Protocol TCP -LocalPort 445 -RemoteAddress LocalSubnet -Profile Private,Domain -Action Allow | Out-Null }");
    }
    static void Plain(string p) { if (p.Length is 0 or > 240 || p.Any(c => c < ' ' || c is '"' or '%' or '`' or '‘' or '’' or '‚' or '‛')) throw new Exception("Choose a folder without special characters in its name"); }
    static string Quote(string s) => "'" + s.Replace("'", "''") + "'";
    static async Task Elevated(string script)
    {
        var shell = Path.Combine(Environment.SystemDirectory, "WindowsPowerShell", "v1.0", "powershell.exe");
        try
        {
            using var p = Process.Start(new ProcessStartInfo(shell, "-NoProfile -NonInteractive -EncodedCommand " + Convert.ToBase64String(System.Text.Encoding.Unicode.GetBytes(script))) { UseShellExecute = true, Verb = "runas", WindowStyle = ProcessWindowStyle.Hidden });
            await p.WaitForExitAsync(); if (p.ExitCode != 0) throw new Exception(p.ExitCode == 3 ? "This PC already shares another folder as Assets. Stop sharing that one first." : "Windows couldn't do that. Try sharing the folder in File Explorer.");
        }
        catch (Win32Exception e) when (e.NativeErrorCode == Cancelled) { throw new Exception("Windows didn't get administrator approval, so nothing changed"); }
    }
}
