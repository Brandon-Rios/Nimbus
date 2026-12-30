using System.Diagnostics;
using System.Globalization;
using System.Text.Json.Nodes;
using Microsoft.Win32;

namespace NimbusDesktop;

// This PC's graphics card and memory, and how well WanGP's settings and models suit them. Sizes are in GB of 1024³ bytes.
// No Windows UI in this file, so desktop/bridge-test can run it on Linux.
public record Card(string Id, string Name, double Gb, bool Cuda);
public sealed class Hardware
{
    public Card[] Cards = Array.Empty<Card>(); public double Ram;
    public const double GB = 1024.0 * 1024 * 1024;

    public static Hardware Read()
    {
        var h = new Hardware { Ram = GC.GetGCMemoryInfo().TotalAvailableMemoryBytes / GB };
        try { h.Cards = Nvidia(Run("nvidia-smi", "--query-gpu=uuid,name,memory.total", "--format=csv,noheader,nounits")); } catch { }
        if (h.Cards.Length == 0 && OperatingSystem.IsWindows()) try { h.Cards = Adapters(); } catch { }
        return h;
    }
    static string Run(string program, params string[] args)
    {
        using var p = Process.Start(new ProcessStartInfo(program, args) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true });
        var text = p.StandardOutput.ReadToEndAsync(); if (!p.WaitForExit(8000)) { try { p.Kill(); } catch { } return ""; }
        return p.ExitCode == 0 ? text.GetAwaiter().GetResult() : "";
    }
    static Card[] Nvidia(string text) => text.Split('\n').Select(l => l.Split(',').Select(x => x.Trim()).ToArray())
        .Where(a => a.Length == 3 && a[0].StartsWith("GPU-") && double.TryParse(a[2], CultureInfo.InvariantCulture, out _)).Select(a => new Card(a[0], a[1], double.Parse(a[2], CultureInfo.InvariantCulture) / 1024, true)).ToArray();
    // Other cards: Windows keeps each display driver's memory size here.
    static Card[] Adapters()
    {
        if (!OperatingSystem.IsWindows()) return Array.Empty<Card>(); var all = new List<Card>();
        using var k = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}"); if (k == null) return Array.Empty<Card>();
        foreach (var n in k.GetSubKeyNames().Where(n => n.Length == 4 && n.All(char.IsDigit)))
            try { using var d = k.OpenSubKey(n); if (d?.GetValue("HardwareInformation.qwMemorySize") is long b && b > 0 && d.GetValue("DriverDesc") is string name) all.Add(new Card(n, name, b / GB, false)); } catch { }
        return all.GroupBy(c => c.Name).Select(g => g.First()).ToArray();
    }
    // The card WanGP was set up for, or the one with the most memory.
    public Card Pick(string id) => Cards.FirstOrDefault(c => c.Id == id) ?? Cards.MaxBy(c => c.Gb);

    // The memory profile WanGP's own installer picks (installation/recommendations.py), or null when something isn't known.
    public string Profile(Card c) => c == null || Ram <= 0 ? null : Ram > 60 ? (c.Gb > 22 ? "1" : "2") : Ram > 30 ? (c.Gb > 22 ? "3" : c.Gb > 11 ? "4" : "5") : "5";
    public Dictionary<string, string> Best(Card c)
    {
        var p = Profile(c); if (p == null) return new();
        return new() { ["video_profile"] = p, ["image_profile"] = p, ["transformer_quantization"] = "\"int8\"", ["text_encoder_quantization"] = "\"int8\"", ["keep_models_loaded"] = "false" };
    }
    // Why a value is a strain on this PC, or "" when it isn't.
    public string Strain(Card c, string key, string value)
    {
        if (Profile(c) == null) return ""; bool bigRam = Ram > 60, someRam = Ram > 30, bigCard = c.Gb > 22;
        return (key, value) switch
        {
            ("video_profile" or "image_profile", "1") when !bigRam || !bigCard => "Meant for about 64 GB of RAM and 24 GB of video memory. On this PC it can run out of memory.",
            ("video_profile" or "image_profile", "2") when !bigRam => "Meant for about 64 GB of RAM. With less, Windows has to use the disk and everything slows down.",
            ("video_profile" or "image_profile", "3") when !bigCard => "Meant for about 24 GB of video memory. On this card it can run out.",
            ("video_profile" or "image_profile", "3.5") when !bigCard => "Meant for about 24 GB of video memory. On this card it can run out.",
            ("video_profile" or "image_profile", "4" or "4.5") when !someRam => "Meant for about 32 GB of RAM. With less, Windows has to use the disk and everything slows down.",
            ("transformer_quantization", "\"bf16\"") when !bigRam || !bigCard => "Model files are about twice the size of 8-bit ones, so they need twice the memory and disk space.",
            ("text_encoder_quantization", "\"bf16\"") when !bigRam => "The text encoder takes about twice the RAM.",
            ("enable_4k_resolutions", "1") when !bigCard => "3K and 4K need much more video memory than this card has to spare. Smaller sizes still work.",
            ("keep_models_loaded", "true") when !bigCard => "Leaves less video memory for the next job and for other programs.",
            _ => "",
        };
    }
    // How a model suits this PC, from the size of the largest part that has to be in memory at once. WanGP moves a model
    // between RAM and the card in pieces, so one that's larger than the card can still run, only slower.
    public (string Fit, string Why) Rate(Card c, double bytes)
    {
        if (c == null || Ram <= 0 || bytes <= 0) return ("", ""); var gb = bytes / GB; var part = $"Its largest part is {(gb < 10 ? gb.ToString("0.0", CultureInfo.InvariantCulture) : gb.ToString("0", CultureInfo.InvariantCulture))} GB";
        if (gb <= c.Gb * .75) return ("good", $"{part}, which fits in this card's {c.Gb:0} GB.");
        if (gb <= Ram * .6) return ("slow", $"{part}. This card has {c.Gb:0} GB, so WanGP also uses RAM, which is slower.");
        return ("heavy", $"{part}. That's a lot for this PC's {Ram:0} GB of RAM and {c.Gb:0} GB of video memory: expect it to be very slow or to fail.");
    }
    public JsonObject Json(Card c, double free) => new()
    {
        ["ram"] = Math.Round(Ram), ["card"] = c?.Name ?? "", ["vram"] = c == null ? 0 : Math.Round(c.Gb), ["cuda"] = c?.Cuda ?? false, ["free"] = free, ["known"] = Profile(c) != null,
    };
}
