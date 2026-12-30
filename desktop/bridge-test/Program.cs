using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using NimbusDesktop;
// dotnet BridgeTest.dll <nimbus url> <pc token> <settings json> <answer to every question: 0, 1 or 2>
var (server, token, answer) = (args[0], args[1], int.Parse(args[3]));
var cfg = JsonSerializer.Deserialize<StudioSettings>(args[2]);
var http = new HttpClient { Timeout = Timeout.InfiniteTimeSpan };
HttpRequestMessage Req(HttpMethod m, string path) { var r = new HttpRequestMessage(m, server + path); r.Headers.Add("x-nimbus-pc", token); return r; }
using var bridge = new StudioBridge(cfg, () => { }, (who, action, detail, note, buttons) => { Console.WriteLine($"ASK {who} {action} | {detail}"); return answer; }, http, Req);
// Lines on stdin drive WanGP the way the settings page does: state, models, download <id>, set <key> <value>, stop, rewind (as if long idle).
_ = Task.Run(async () =>
{
    string l; while ((l = await Console.In.ReadLineAsync()) != null) try
    {
        var c = l.Split(' ', 3);
        if (c[0] == "models") bridge.Wan.ListModels(); else if (c[0] == "download") bridge.Wan.Download(c[1]); else if (c[0] == "set") bridge.Wan.Set(c[1], c[2]);
        else if (c[0] == "tune") bridge.Wan.Tune(); else if (c[0] == "stop") bridge.Wan.Stop(); else if (c[0] == "cancel") bridge.Wan.CancelHelper(); else if (c[0] == "rewind") bridge.Wan.LastUse = DateTime.UtcNow.AddHours(-5);
        Console.WriteLine("STATE " + bridge.Wan.State().ToJsonString());
    }
    catch (Exception e) { Console.WriteLine("STATE " + new JsonObject { ["threw"] = e.Message }.ToJsonString()); }
});
await Task.Delay(1200); Console.WriteLine("READY");
while (true)
{
    try
    {
        using var q = Req(HttpMethod.Get, "/api/pc/poll"); q.Headers.Add("x-nimbus-apps", bridge.Header); using var r = await http.SendAsync(q); r.EnsureSuccessStatusCode();
        var job = JsonNode.Parse(await r.Content.ReadAsStringAsync())?["job"]; if (job == null) continue;
        _ = Task.Run(async () =>
        {
            JsonObject o; try { o = await bridge.Run((string)job["id"], (string)job["bot"], (string)job["cmd"], job["args"] as JsonObject); o["ok"] = true; } catch (Exception e) { o = new JsonObject { ["ok"] = false, ["error"] = e.Message }; }
            o["id"] = (string)job["id"]; using var p = Req(HttpMethod.Post, "/api/pc/result"); p.Content = new StringContent(o.ToJsonString(), Encoding.UTF8, "application/json"); using var x = await http.SendAsync(p);
        });
    }
    catch (Exception e) { Console.WriteLine("ERR " + e.Message); await Task.Delay(300); }
}
