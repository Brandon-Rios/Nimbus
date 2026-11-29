using System.Diagnostics;

namespace NimbusDesktop;

// Bots run on Claude Code. Solo mode checks for it and, if it's missing, installs it with Anthropic's
// Windows installer (the same one claude.ai lists). Signing in to Claude is done in Nimbus afterwards.
public static class ClaudeCode
{
    static string LocalBin => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".local", "bin", "claude.exe");

    public static bool Installed()
    {
        if (File.Exists(LocalBin)) return true;
        try
        {
            using var p = Process.Start(new ProcessStartInfo("where.exe", "claude.exe") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true });
            p.StandardOutput.ReadToEnd();
            p.WaitForExit();
            return p.ExitCode == 0;
        }
        catch { return false; }
    }

    public static async Task<bool> InstallAsync()
    {
        var psi = new ProcessStartInfo("powershell.exe", "-NoProfile -ExecutionPolicy Bypass -Command \"irm https://claude.ai/install.ps1 | iex\"")
        { UseShellExecute = false, CreateNoWindow = true };
        using var p = Process.Start(psi);
        await p.WaitForExitAsync();
        return Installed();
    }
}
