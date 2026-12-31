using System.Net.Security;
using System.Security.Cryptography.X509Certificates;
using NimbusDesktop;
// dotnet UpdateTest.dll <server url> <install folder> <me or everyone>. Reads commands on stdin: check, get, apply, state.
Installer.InstallDir = args[1]; Installer.Machine = args[2] == "everyone";
var up = new Updater(new Config { Server = args[0], Token = "key" }, () => Task.FromResult(""));
var seen = 0; Console.WriteLine("READY " + Updater.Current);
string l; while ((l = Console.In.ReadLine()) != null)
{
    var r = "";
    try
    {
        if (l == "apply") r = up.Apply() + "";
        else if (l == "failed") up.Failed("blocked");
        else if (l is "check" or "get") { seen = 0; var t = up.Check(l == "get"); while (!t.IsCompleted) { if (up.Phase == "downloading" && up.Percent is > 0 and < 100) seen = up.Percent; await Task.Delay(5); } r = await t + ""; }
        else if (l == "twice") { var a = up.Check(true); r = await up.Check(true) + "," + await a; }
    }
    catch (Exception e) { r = "threw " + e.Message; }
    var s = up.State(); s["result"] = r; s["ready"] = up.Ready; s["latest"] = up.Latest; s["seen"] = seen; s["registered"] = Installer.Version; Console.WriteLine(s.ToJsonString());
}
namespace NimbusDesktop
{
    // Stand-ins for the Windows parts Updater uses.
    public class Config { public string Server, Token; }
    static class Pins { public static bool Check(Config c, Uri u, X509Certificate x, SslPolicyErrors e) => true; }
    static class Installer { public static string InstallDir, Version = ""; public static bool Machine, IsInstalledCopy = true; public static string InstalledExe => Path.Combine(InstallDir, "Nimbus.exe"); public static void UpdateVersion(string v) => Version = v; }
}
