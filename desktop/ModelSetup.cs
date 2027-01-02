using System.Diagnostics;
using System.IO.Compression;
using System.Net.Http;
using System.Net.NetworkInformation;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;

namespace NimbusDesktop;

// Built-in recipes only. The server names a runtime and a model; it never sends a command or a path.
public static class ModelSetup
{
    const string LlamaTag = "b13880";
    static readonly HttpClient Http = new() { Timeout = TimeSpan.FromHours(2) };
    static readonly Dictionary<string, (string File, string Url, string Sha)> Gguf = new()
    {
        ["qwen3:4b"] = ("Qwen3-4B-Q4_K_M.gguf", "https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf", "7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5"),
        ["qwen3:8b"] = ("Qwen3-8B-Q4_K_M.gguf", "https://huggingface.co/Qwen/Qwen3-8B-GGUF/resolve/main/Qwen3-8B-Q4_K_M.gguf", "d98cdcbd03e17ce47681435b5150e34c1417f50b5c0019dd560e4882c5745785"),
        ["qwen3:14b"] = ("Qwen3-14B-Q4_K_M.gguf", "https://huggingface.co/Qwen/Qwen3-14B-GGUF/resolve/main/Qwen3-14B-Q4_K_M.gguf", "500a8806e85ee9c83f3ae08420295592451379b4f8cf2d0f41c15dffeb6b81f0"),
    };

    public static async Task<JsonObject> Run(Config cfg, MainForm ui, JsonObject args, Func<string, Task> progress)
    {
        if (cfg.PcPaused || string.IsNullOrEmpty(cfg.Token)) throw new InvalidOperationException("PC access is off.");
        string runtime = args["runtime"]?.ToString() ?? "", model = args["model"]?.ToString() ?? "qwen3:8b";
        int port = int.TryParse(args["port"]?.ToString(), out var p) ? p : 8080;
        int context = int.TryParse(args["context"]?.ToString(), out var c) ? c : 32768;
        string key = args["key"]?.ToString() ?? "";
        if (runtime is not ("ollama" or "llama.cpp" or "strata" or "polystrata"))
            throw new InvalidOperationException("That runtime is started with a command, not from this PC.");
        var ask = ui.Ask("Nimbus", "wants to set up a local model on this PC",
            $"{runtime} · {model}\nThis downloads software and a model, then starts it so Nimbus can use it.",
            "Only allow this if you asked Nimbus to set up a local model.", new[] { "Allow", "Don't allow" }, true);
        if (ask != 0) throw new InvalidOperationException("The user didn't allow model setup.");

        var root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Nimbus", "local-host");
        Directory.CreateDirectory(root);
        string start;
        if (runtime == "ollama") start = await SetupOllama(root, model, port, context, progress);
        else if (runtime == "llama.cpp") start = await SetupLlama(root, model, port, context, progress);
        else start = await SetupFamily(root, runtime, key, progress);

        cfg.Model = new ModelLauncher
        {
            FileName = start, DirectoryName = Path.GetDirectoryName(start),
            Link = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(cfg.Server + "\n" + cfg.Token))),
            Group = "Local\\NimbusModel-" + Guid.NewGuid().ToString("N")
        };
        cfg.Save();
        await progress("Starting the model");
        ModelLauncher.Control(cfg, "start", LanHost());
        if (runtime == "ollama")
        {
            await Task.Delay(3000);
            var exe = FindOllama() ?? throw new IOException("Ollama is not installed.");
            await progress("Downloading " + model);
            var pull = Process.Start(new ProcessStartInfo(exe, "pull " + model) { UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true });
            pull?.WaitForExit(2 * 60 * 60_000);
            if (pull?.ExitCode != 0) throw new IOException("Ollama could not download " + model);
        }
        var url = $"http://{LanHost()}:{port}";
        return new JsonObject { ["url"] = url, ["key"] = key, ["state"] = "running" };
    }

    static string LanHost()
    {
        foreach (var n in NetworkInterface.GetAllNetworkInterfaces())
            foreach (var a in n.GetIPProperties().UnicastAddresses)
                if (a.Address.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork && !System.Net.IPAddress.IsLoopback(a.Address))
                {
                    var ip = a.Address.ToString();
                    if (ip.StartsWith("10.") || ip.StartsWith("192.168.") || ip.StartsWith("172.")) return ip;
                }
        return "127.0.0.1";
    }

    static async Task Download(string url, string file, string sha, Func<string, Task> progress)
    {
        if (File.Exists(file) && (sha.Length == 0 || Hash(file) == sha)) { await progress("Already have " + Path.GetFileName(file)); return; }
        await progress("Downloading " + Path.GetFileName(file));
        var part = file + ".part";
        using (var r = await Http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead))
        {
            r.EnsureSuccessStatusCode();
            await using var input = await r.Content.ReadAsStreamAsync();
            await using var output = File.Create(part);
            await input.CopyToAsync(output);
        }
        if (sha.Length > 0 && Hash(part) != sha) { File.Delete(part); throw new IOException("Checksum mismatch: " + Path.GetFileName(file)); }
        File.Move(part, file, true);
    }
    static string Hash(string file) { using var s = File.OpenRead(file); return Convert.ToHexString(SHA256.HashData(s)).ToLowerInvariant(); }

    static async Task<string> SetupOllama(string root, string model, int port, int context, Func<string, Task> progress)
    {
        var exe = FindOllama();
        if (exe == null)
        {
            await progress("Installing Ollama");
            var setup = Path.Combine(root, "OllamaSetup.exe");
            await Download("https://ollama.com/download/OllamaSetup.exe", setup, "", progress);
            var p = Process.Start(new ProcessStartInfo(setup, "/SILENT") { UseShellExecute = true });
            p?.WaitForExit(10 * 60_000);
            exe = FindOllama() ?? throw new IOException("Ollama did not install. Install it from ollama.com, then try again.");
        }
        var start = Path.Combine(root, "start-ollama.bat");
        File.WriteAllText(start, $"@echo off\r\nset OLLAMA_HOST=0.0.0.0:{port}\r\nset OLLAMA_CONTEXT_LENGTH={context}\r\n\"{exe}\" serve\r\n");
        File.WriteAllText(Path.Combine(root, "ollama-model.txt"), model);
        return start;
    }
    static string FindOllama()
    {
        var local = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Ollama", "ollama.exe");
        if (File.Exists(local)) return local;
        var path = Environment.GetEnvironmentVariable("PATH") ?? "";
        foreach (var dir in path.Split(Path.PathSeparator))
        {
            var hit = Path.Combine(dir, "ollama.exe");
            if (File.Exists(hit)) return hit;
        }
        return null;
    }

    static async Task<string> SetupLlama(string root, string model, int port, int context, Func<string, Task> progress)
    {
        if (!Gguf.TryGetValue(model, out var g)) g = Gguf["qwen3:8b"];
        var bin = Path.Combine(root, "llama");
        Directory.CreateDirectory(bin);
        var cuda = CudaTag();
        var packs = cuda == "13.5"
            ? new[] { ("llama-" + LlamaTag + "-bin-win-cuda-13.5-x64.zip", "321d23e11ac644eafd57675c3231d8e9f42090294a9b9e3e90b0084c00bd594a"), ("cudart-llama-bin-win-cuda-13.5-x64.zip", "c2bf4cc202bfbaaa7a0b75f5082457c3811326947bb216059b72839d844e9cba") }
            : cuda == "12.4"
            ? new[] { ("llama-" + LlamaTag + "-bin-win-cuda-12.4-x64.zip", "657ff47fece15f540d82dc7cd4fd351bb186a112566e87fd7976cf2e15195eba"), ("cudart-llama-bin-win-cuda-12.4-x64.zip", "8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6") }
            : new[] { ("llama-" + LlamaTag + "-bin-win-vulkan-x64.zip", "7cdfd16bd222b31295d97ef27154d55a0604b097fa6231e773dd00152900b95a") };
        foreach (var (name, sha) in packs)
        {
            var zip = Path.Combine(root, name);
            await Download($"https://github.com/ggml-org/llama.cpp/releases/download/{LlamaTag}/{name}", zip, sha, progress);
            ZipFile.ExtractToDirectory(zip, bin, true);
        }
        var server = Directory.GetFiles(bin, "llama-server.exe", SearchOption.AllDirectories).FirstOrDefault()
            ?? throw new IOException("llama-server.exe was not in the download.");
        var gguf = Path.Combine(root, g.File);
        await Download(g.Url, gguf, g.Sha, progress);
        var start = Path.Combine(root, "start-llama.bat");
        File.WriteAllText(start, $"@echo off\r\ncd /d \"%~dp0\"\r\n\"{server}\" -m \"{gguf}\" --host 0.0.0.0 --port {port} -c {context} --jinja -np 1\r\n");
        return start;
    }
    static string CudaTag()
    {
        try
        {
            var p = Process.Start(new ProcessStartInfo("nvidia-smi") { RedirectStandardOutput = true, UseShellExecute = false, CreateNoWindow = true });
            var text = p?.StandardOutput.ReadToEnd() ?? "";
            p?.WaitForExit(5000);
            if (text.Contains("CUDA") && System.Text.RegularExpressions.Regex.IsMatch(text, @"CUDA[^:\n]*Version:\s*1[3-9]")) return "13.5";
            if (text.Contains("CUDA")) return "12.4";
        }
        catch { }
        return "";
    }

    static async Task<string> SetupFamily(string root, string runtime, string key, Func<string, Task> progress)
    {
        var dir = Path.Combine(root, runtime);
        var repo = runtime == "polystrata" ? "https://github.com/simplexai-labs/PolyStrata.git" : "https://github.com/Niko1221/Strata.git";
        if (!File.Exists(Path.Combine(dir, "START-HERE.bat")))
        {
            await progress("Downloading " + runtime);
            if (Directory.Exists(dir)) Directory.Delete(dir, true);
            var git = Process.Start(new ProcessStartInfo("git", $"clone --depth 1 {repo} \"{dir}\"") { UseShellExecute = false });
            git?.WaitForExit(10 * 60_000);
            if (!File.Exists(Path.Combine(dir, "START-HERE.bat"))) throw new IOException("Git is needed to download " + runtime + ". Install Git for Windows, then try again.");
        }
        await progress("Installing a model. This can take a long time.");
        var args = runtime == "polystrata" ? $"--yes --host 0.0.0.0 --api-key {key}" : "--yes";
        var setup = Process.Start(new ProcessStartInfo(Path.Combine(dir, "START-HERE.bat"), args) { WorkingDirectory = dir, UseShellExecute = true });
        setup?.WaitForExit(3 * 60 * 60_000);
        var start = Path.Combine(root, "start-" + runtime + ".bat");
        File.WriteAllText(start, $"@echo off\r\ncd /d \"{dir}\"\r\nset STRATA_API_KEY={key}\r\nset POLYSTRATA_API_KEY={key}\r\nSTART-HERE.bat\r\n");
        return start;
    }
}
