using System.Diagnostics;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.ServiceProcess;

namespace NimbusDesktop;

sealed class ServerHost : ServiceBase
{
    const string NameId = "NimbusServer";
    internal const string Account = @"NT SERVICE\NimbusServer";
    static readonly string Root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), NameId);
    static readonly string State = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Nimbus");
    static readonly string Secret = Path.Combine(State, "password.txt");
    static readonly string LogFile = Path.Combine(State, "service.log");
    readonly object gate = new();
    Process node;
    volatile bool stopping;

    public static void RunService() => Run(new ServerHost { ServiceName = NameId, CanShutdown = true });

    static void Command(string tool, params string[] args)
    {
        var start = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, tool + ".exe"))
            { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true };
        foreach (var arg in args) start.ArgumentList.Add(arg);
        using var p = Process.Start(start);
        var output = p.StandardOutput.ReadToEnd();
        p.WaitForExit();
        if (p.ExitCode != 0) throw new IOException($"{tool} failed ({p.ExitCode}). {output}");
    }

    public static void Install()
    {
        Environment.ExitCode = 1;
        try
        {
            var exe = Path.Combine(Root, "NimbusServer.exe");
            using var service = new ServiceController(NameId);
            var existing = ServiceController.GetServices().Any(s => s.ServiceName.Equals(NameId, StringComparison.OrdinalIgnoreCase));
            if (Directory.Exists(Path.Combine(Root, "workspace")) && Directory.Exists(State))
                throw new IOException("Both server data locations exist. Preserve both and resolve the conflict before updating.");
            if (existing && service.Status != ServiceControllerStatus.Stopped)
            {
                service.Stop();
                service.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromSeconds(30));
            }
            Directory.CreateDirectory(Root);
            File.Copy(Environment.ProcessPath, exe, true);
            Installer.ExtractSolo(Root);
            var claude = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".local", "bin", "claude.exe");
            if (File.Exists(claude)) File.Copy(claude, Path.Combine(Root, "node", "claude.exe"), true);
            if (!existing)
                Command("sc", "create", NameId, "binPath=", $"\"{exe}\" --service", "start=", "auto", "obj=", Account);
            Command("sc", "failure", NameId, "reset=", "86400", "actions=", "restart/5000/restart/15000/restart/60000");
            // Move the stopped workspace as a unit, including SQLite journals, credentials and TLS keys.
            var legacy = Path.Combine(Root, "workspace");
            if (Directory.Exists(legacy))
            {
                if (Directory.Exists(State)) throw new IOException("Both server data locations exist. Preserve both and resolve the conflict before updating.");
                Directory.Move(legacy, State);
            }
            Directory.CreateDirectory(State);
            Command("icacls", State, "/inheritance:r", "/grant:r", "*S-1-5-18:(OI)(CI)F",
                "*S-1-5-32-544:(OI)(CI)F", Account + ":(OI)(CI)M");
            if (!File.Exists(Secret)) File.WriteAllText(Secret, Convert.ToHexString(RandomNumberGenerator.GetBytes(18)));
            service.Refresh();
            service.Start();
            service.WaitForStatus(ServiceControllerStatus.Running, TimeSpan.FromSeconds(30));
            var cert = Path.Combine(State, "tls", "cert.pem");
            using var expected = X509Certificate2.CreateFromPem(File.ReadAllText(cert));
            using var handler = new HttpClientHandler { ServerCertificateCustomValidationCallback =
                (_, actual, _, _) => actual != null && actual.Equals(expected) };
            using var http = new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(2) };
            for (int i = 0; ; i++)
            {
                try { using var response = http.GetAsync("https://localhost:8443/api/auth-methods").GetAwaiter().GetResult();
                    response.EnsureSuccessStatusCode(); break; }
                catch when (i < 20) { Thread.Sleep(500); }
            }
            var note = File.Exists(Path.Combine(Root, "node", "claude.exe")) ? "" :
                "\nInstall Claude Code and rerun Server setup to enable Claude bots.";
            MessageBox.Show($"Connect to https://{Environment.MachineName}:8443\n\nPassword (also saved in {Secret})\n{File.ReadAllText(Secret)}\n\nCertificate SHA-256\n{expected.GetCertHashString(HashAlgorithmName.SHA256)}\n\nAllow TCP 8443 only on your trusted network or VPN.{note}", "Nimbus Server");
            Environment.ExitCode = 0;
        }
        catch (Exception e) { MessageBox.Show(e.Message + "\nCheck " + LogFile, "Server setup failed"); }
    }

    static void EnsureCertificate()
    {
        var dir = Directory.CreateDirectory(Path.Combine(State, "tls")).FullName;
        var cert = Path.Combine(dir, "cert.pem");
        if (File.Exists(cert)) return;
        using var rsa = RSA.Create(3072);
        var request = new CertificateRequest("CN=Nimbus", rsa, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        var names = new SubjectAlternativeNameBuilder();
        names.AddDnsName("localhost");
        names.AddDnsName(Environment.MachineName);
        names.AddIpAddress(System.Net.IPAddress.Loopback);
        request.CertificateExtensions.Add(names.Build());
        using var result = request.CreateSelfSigned(DateTimeOffset.UtcNow.AddMinutes(-5), DateTimeOffset.UtcNow.AddYears(3));
        File.WriteAllText(Path.Combine(dir, "key.pem"), rsa.ExportPkcs8PrivateKeyPem());
        File.WriteAllText(cert, result.ExportCertificatePem());
    }

    protected override void OnStart(string[] args)
    {
        EnsureCertificate();
        Launch();
    }

    void Launch()
    {
        lock (gate)
        {
            if (stopping) return;
            var bin = Path.Combine(Root, "node");
            var start = new ProcessStartInfo(Path.Combine(bin, "node.exe"), "server.js") {
                WorkingDirectory = Path.Combine(Root, "server"), UseShellExecute = false,
                RedirectStandardError = true, RedirectStandardOutput = true, CreateNoWindow = true
            };
            var env = start.Environment;
            env["NIMBUS_DATA"] = env["HOME"] = env["USERPROFILE"] = State;
            env["NIMBUS_PASSWORD"] = File.ReadAllText(Secret).Trim();
            env["NIMBUS_HOST"] = "0.0.0.0";
            env["NIMBUS_CLAUDE_PROXY_PORT"] = "0";
            env["PORT"] = "8787";
            env["NIMBUS_HTTPS_PORT"] = "8443";
            env["NIMBUS_DESKTOP_PORT"] = "0";
            env["NIMBUS_SELF_RESTART"] = env["NIMBUS_SERVICE_TLS"] = "1";
            env["PATH"] = bin + ";" + env["PATH"];
            node = new Process { StartInfo = start, EnableRaisingEvents = true };
            node.OutputDataReceived += Log;
            node.ErrorDataReceived += Log;
            node.Exited += (_, _) => {
                if (node.ExitCode != 0 && !stopping) Environment.Exit(1);
                ThreadPool.QueueUserWorkItem(_ => { Thread.Sleep(2000); Launch(); });
            };
            node.Start();
            node.BeginOutputReadLine();
            node.BeginErrorReadLine();
        }
    }

    void Log(object sender, DataReceivedEventArgs e)
    {
        if (e.Data == null) return;
        lock (gate)
        {
            try {
                if (File.Exists(LogFile) && new FileInfo(LogFile).Length > 5000000) File.Move(LogFile, LogFile + ".old", true);
                File.AppendAllText(LogFile, $"{DateTime.UtcNow:o} {e.Data}\n");
            } catch (IOException) { }
        }
    }

    protected override void OnShutdown() => OnStop();
    protected override void OnStop()
    {
        lock (gate) stopping = true;
        if (node != null && !node.HasExited) { node.Kill(true); node.WaitForExit(10000); }
    }
}
