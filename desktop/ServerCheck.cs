using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text.Json;

namespace NimbusDesktop;

static class ServerCheck
{
    public static string Address(string input)
    {
        input = input.Trim();
        if (!input.Contains("://")) input = "https://" + input;
        const string message = "Enter a server address like https://nimbus.example.com or https://nimbus.local:8443.";
        if (!Uri.TryCreate(input, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https")
            || uri.UserInfo != "" || uri.Port == 0 || uri.Host.Length == 0
            || !System.Text.RegularExpressions.Regex.IsMatch(input, @"^https?://[^/?#@\\\s]+/?$", System.Text.RegularExpressions.RegexOptions.IgnoreCase)
            || input.TrimEnd('/').EndsWith(':'))
            throw new ArgumentException(message);
        return uri.GetLeftPart(UriPartial.Authority);
    }

    public sealed class Untrusted(string fingerprint) : Exception
    {
        public string Fingerprint => fingerprint;
    }

    public static async Task Test(string address, string pin, CancellationToken cancel)
    {
        string untrusted = null;
        using var handler = new HttpClientHandler { UseCookies = false, AllowAutoRedirect = false };
        handler.ServerCertificateCustomValidationCallback = (_, cert, _, errors) => {
            if (cert == null) return false;
            var fingerprint = cert.GetCertHashString(HashAlgorithmName.SHA256);
            if (errors == SslPolicyErrors.None && pin == null || pin == fingerprint) return true;
            untrusted = fingerprint;
            return false;
        };
        using var client = new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(8), MaxResponseContentBufferSize = 16384 };
        try
        {
            using var r = await client.GetAsync(address + "/api/auth-methods", cancel);
            if ((int)r.StatusCode is >= 300 and < 400)
                throw new IOException("This address redirects elsewhere. Enter the final Nimbus address from your browser.");
            if (r.StatusCode != HttpStatusCode.OK)
                throw new IOException($"Server returned HTTP {(int)r.StatusCode}. Check the address, port and proxy settings.");
            using var doc = JsonDocument.Parse(await r.Content.ReadAsByteArrayAsync(cancel));
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("password", out var pass)
                || !root.TryGetProperty("accounts", out var accounts)
                || pass.ValueKind is not (JsonValueKind.True or JsonValueKind.False)
                || accounts.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
                throw new JsonException();
        }
        catch (JsonException) { throw new IOException("This address responded, but it doesn’t look like Nimbus. Check the server and port."); }
        catch (OperationCanceledException) when (!cancel.IsCancellationRequested) { throw new IOException("Connection timed out. Check the server, network or VPN."); }
        catch (HttpRequestException) when (untrusted != null) { throw new Untrusted(untrusted); }
        catch (HttpRequestException e) {
            throw new IOException(e.HttpRequestError switch {
                HttpRequestError.NameResolutionError => "Server name not found. Check the spelling and your network or VPN.",
                HttpRequestError.SecureConnectionError => "HTTPS failed. Check the certificate, protocol and port.",
                _ when e.InnerException is SocketException { SocketErrorCode: SocketError.ConnectionRefused }
                    => "Connection refused. Check the port and make sure Nimbus is running.",
                _ => "Couldn’t reach Nimbus. Check the server address, port and network or VPN."
            });
        }
    }
}
