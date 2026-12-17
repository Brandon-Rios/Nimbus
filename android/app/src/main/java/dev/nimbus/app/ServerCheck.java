package dev.nimbus.app;

import java.io.*;
import java.net.*;
import javax.net.ssl.*;
import org.json.JSONObject;

/** Check Nimbus without session cookies, credentials or redirects. */
final class ServerCheck {
    static URI address(String value) throws Exception {
        String u = value.trim();
        if (!u.contains("://")) u = "https://" + u;
        URI uri = new URI(u);
        if (!("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()))
                || uri.getHost() == null || uri.getUserInfo() != null || uri.getPort() == 0
                || uri.getPort() > 65535 || uri.getRawAuthority().endsWith(":")
                || uri.getQuery() != null || uri.getFragment() != null || !uri.getRawPath().matches("/?"))
            throw new IllegalArgumentException();
        return new URI(uri.getScheme().toLowerCase(java.util.Locale.ROOT), null,
                uri.getHost().toLowerCase(java.util.Locale.ROOT), uri.getPort(), null, null, null);
    }

    static final class Untrusted extends IOException {
        final String fingerprint;
        Untrusted(String fp) { fingerprint = fp; }
    }

    static void test(URI address, String pin) throws Exception {
        try {
            request(address, pin, null);
        } catch (SSLException tls) {
            // Capture a candidate fingerprint without trusting it or issuing an HTTP request.
            String[] seen = new String[1];
            try { request(address, null, seen); }
            catch (IOException ignored) { }
            if (seen[0] != null && !seen[0].isEmpty() && !seen[0].equals(pin))
                throw new Untrusted(seen[0]);
            throw tls;
        }
    }

    private static void request(URI address, String pin, String[] seen) throws Exception {
        HttpURLConnection c = (HttpURLConnection) address.resolve("/api/auth-methods").toURL().openConnection();
        try {
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setConnectTimeout(6500);
            c.setReadTimeout(6500);
            if (c instanceof HttpsURLConnection && (pin != null || seen != null)) {
                HttpsURLConnection https = (HttpsURLConnection)c;
                https.setSSLSocketFactory(Trust.pinnedFactory(pin, seen));
                https.setHostnameVerifier(Trust.PINNED_HOST);
            }
            int status = c.getResponseCode();
            if (status >= 300 && status < 400)
                throw new IOException("Address redirects elsewhere. Enter the final address shown in your browser.");
            if (status != 200) throw new IOException("HTTP " + status + ". Check the server address, port and proxy.");
            try (InputStream in = c.getInputStream()) {
                byte[] buf = new byte[16385];
                int total = 0, n;
                while (total < buf.length && (n = in.read(buf, total, buf.length - total)) != -1) total += n;
                if (total < buf.length) {
                    try {
                        JSONObject j = new JSONObject(new String(buf, 0, total, java.nio.charset.StandardCharsets.UTF_8));
                        if (j.opt("password") instanceof Boolean && j.opt("accounts") instanceof Boolean) return;
                    } catch (org.json.JSONException ignored) { }
                }
            }
            throw new IOException("This address responded, but it doesn’t look like Nimbus. Check the address and port.");
        } finally { c.disconnect(); }
    }

    static String explain(Exception e) {
        if (e instanceof UnknownHostException) return "Server name not found. Check the spelling, network or VPN.";
        if (e instanceof SocketTimeoutException) return "Connection timed out. Check the server, network or VPN.";
        if (e instanceof SSLException) return "HTTPS failed. Check the certificate, protocol and port.";
        if (e instanceof ConnectException) return "Couldn’t connect. Check the port and make sure Nimbus is running.";
        if (e.getClass() == IOException.class && e.getMessage() != null) return e.getMessage();
        return "Couldn’t reach Nimbus. Check the address and network.";
    }
}
