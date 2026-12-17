package dev.nimbus.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.text.InputType;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;

/** Nimbus in a WebView, with microphone (dictation), file uploads, and approval/reply notifications. */
public class MainActivity extends Activity {
    private static final int REQ_MIC = 1, REQ_FILES = 2, REQ_NOTIFY = 3;
    static boolean visible = false;

    private WebView web;
    private PermissionRequest pendingMic;
    private String pendingShare; // JSON handed to the page once it has loaded (see deliverShare)
    private ValueCallback<Uri[]> pendingFiles;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#11131a"));
        // Android 15 draws apps edge to edge (under the status bar, nav bar and keyboard) and ignores
        // adjustResize. A WebView ignores its own padding, so pad a container around it instead.
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#11131a"));
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets b = insets.getInsets(android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.ime() | android.view.WindowInsets.Type.displayCutout());
                v.setPadding(b.left, b.top, b.right, b.bottom);
                return android.view.WindowInsets.CONSUMED;
            });
        } else root.setFitsSystemWindows(true);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        // Lay out like a phone browser: honour the page's viewport tag, and don't let the phone's font-size
        // setting scale the page on top of it (that breaks the layout; pinch zoom still works).
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setTextZoom(100);
        s.setSupportZoom(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setUserAgentString(s.getUserAgentString() + " NimbusApp/2");
        web.addJavascriptInterface(new Bridge(), "NimbusApp");
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);

        web.setWebViewClient(new WebViewClient() {
            @Override public void onReceivedSslError(WebView v, SslErrorHandler h, SslError err) { handleSsl(h, err); }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                // Our own server stays in the app; other links (docs, Google sign-in pages, etc.) open in the browser,
                // except Google sign-in, which must finish in the app so the session cookie lands here.
                Uri u = r.getUrl(), base = Uri.parse(Trust.serverUrl(MainActivity.this));
                String host = u.getHost() == null ? "" : u.getHost();
                if (host.equals(base.getHost()) || host.equals("accounts.google.com")) return false;
                startActivity(new Intent(Intent.ACTION_VIEW, u));
                return true;
            }
            @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) { pageHost = Uri.parse(url).getHost(); }
            @Override public void onPageFinished(WebView v, String url) {
                pageHost = Uri.parse(url).getHost();
                CookieManager.getInstance().flush();
                deliverShare();
                if (CookieManager.getInstance().getCookie(Trust.serverUrl(MainActivity.this)) != null) { startEvents(); Updater.check(MainActivity.this, false); }
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) askForUrl("Couldn’t reach Nimbus (" + e.getDescription() + "). Check the address:");
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest req) {
                // Only the Nimbus page asks: the mic (dictation, voice mode) and the camera (photos, voice mode).
                boolean ours = req.getOrigin() != null && req.getOrigin().getHost() != null
                        && req.getOrigin().getHost().equals(Uri.parse(Trust.serverUrl(MainActivity.this)).getHost());
                if (!ours) { req.deny(); return; }
                java.util.List<String> need = new java.util.ArrayList<>();
                for (String r : req.getResources()) {
                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r) && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.RECORD_AUDIO);
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r) && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.CAMERA);
                }
                if (need.isEmpty()) grantAllowed(req);
                else { pendingMic = req; requestPermissions(need.toArray(new String[0]), REQ_MIC); }
            }
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (pendingFiles != null) pendingFiles.onReceiveValue(null);
                pendingFiles = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try { startActivityForResult(Intent.createChooser(i, "Attach files"), REQ_FILES); }
                catch (Exception e) { pendingFiles = null; return false; }
                return true;
            }
        });

        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIFY);

        readShare(getIntent());
        if (Trust.serverUrl(this) == null) askForUrl("Your Nimbus address:");
        else load(getIntent());
    }

    private void load(Intent intent) {
        String url = Trust.serverUrl(this);
        String thread = intent == null ? null : intent.getStringExtra("thread");
        web.loadUrl(url + "/" + (thread != null ? "#" + thread : ""));
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (Updater.ACTION_DONE.equals(intent.getAction())) { Updater.onInstallStatus(this, intent); return; }
        if (readShare(intent)) { deliverShare(); return; }
        String thread = intent.getStringExtra("thread");
        if (thread != null) web.evaluateJavascript("location.hash = " + org.json.JSONObject.quote(thread), null);
    }

    /** Shared text, links and files from another app, packed as JSON for the page's window.nimbusShare(). */
    private boolean readShare(Intent intent) {
        if (intent == null) return false;
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) return false;
        try {
            org.json.JSONObject share = new org.json.JSONObject();
            String text = intent.getStringExtra(Intent.EXTRA_TEXT), subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
            share.put("text", (subject != null && text != null && !text.contains(subject) ? subject + "\n" : "") + (text != null ? text : ""));
            java.util.ArrayList<Uri> uris = new java.util.ArrayList<>();
            boolean t33 = android.os.Build.VERSION.SDK_INT >= 33; // typed getters only exist from Android 13
            if (Intent.ACTION_SEND.equals(action)) {
                Uri u = t33 ? intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class) : intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (u != null) uris.add(u);
            } else {
                java.util.ArrayList<Uri> l = t33 ? intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri.class) : intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (l != null) uris.addAll(l);
            }
            org.json.JSONArray files = new org.json.JSONArray();
            for (Uri u : uris.subList(0, Math.min(uris.size(), 10))) {
                String name = "shared-file", type = getContentResolver().getType(u);
                try (android.database.Cursor c = getContentResolver().query(u, new String[]{android.provider.OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                    if (c != null && c.moveToFirst()) name = c.getString(0);
                }
                try (java.io.InputStream in = getContentResolver().openInputStream(u)) {
                    byte[] data = in.readAllBytes();
                    if (data.length > 20 * 1024 * 1024) continue; // Nimbus's upload limit
                    files.put(new org.json.JSONObject().put("name", name).put("type", type == null ? "" : type)
                            .put("data", android.util.Base64.encodeToString(data, android.util.Base64.NO_WRAP)));
                }
            }
            share.put("files", files);
            pendingShare = share.toString();
            intent.setAction(Intent.ACTION_MAIN); // don't re-share on rotation
            return true;
        } catch (Exception e) { return false; }
    }
    private void deliverShare() {
        if (pendingShare == null) return;
        final String js = "window.nimbusShare ? (window.nimbusShare(" + pendingShare + "), 'ok') : 'wait'";
        web.evaluateJavascript(js, (r) -> { if (r != null && r.contains("ok")) pendingShare = null; });
    }

    private void askForUrl(String message) {
        int pad = Math.round(24 * getResources().getDisplayMetrics().density);
        android.widget.LinearLayout panel = new android.widget.LinearLayout(this);
        panel.setOrientation(android.widget.LinearLayout.VERTICAL);
        panel.setPadding(pad, pad / 2, pad, 0);
        final EditText in = new EditText(this);
        in.setSingleLine();
        in.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        in.setHint("https://server.example.com:8443");
        String cur = Trust.serverUrl(this);
        // Show the packaged origin for confirmation on first use. Updates retain the user's choice.
        in.setText(cur != null ? cur : getString(R.string.download_origin));
        panel.addView(in);
        android.widget.TextView help = new android.widget.TextView(this);
        help.setText("Use the address shown by Nimbus Server. Join its Wi-Fi or VPN, then sign in to see your chats, approvals and tasks.");
        help.setPadding(0, pad / 2, 0, pad / 2);
        panel.addView(help);
        final String instructions = help.getText().toString();
        help.setAccessibilityLiveRegion(android.view.View.ACCESSIBILITY_LIVE_REGION_POLITE);
        android.widget.Button test = new android.widget.Button(this);
        test.setText("Test connection");
        panel.addView(test);
        android.widget.ScrollView scroll = new android.widget.ScrollView(this);
        scroll.addView(panel);
        AlertDialog dialog = new AlertDialog.Builder(this).setTitle("Connect to Nimbus")
                .setIcon(getApplicationInfo().icon).setMessage(message).setView(scroll)
                .setCancelable(false).setNegativeButton(cur == null ? "Exit" : "Cancel",
                        (d, w) -> { if (cur == null) finish(); })
                .setPositiveButton("Connect", null).show();
        android.widget.Button connect = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
        class Check {
            String accepted;
            void busy(boolean running) {
                in.setEnabled(!running);
                test.setEnabled(!running);
                connect.setEnabled(!running);
            }
            boolean active() { return dialog.isShowing() && !isFinishing() && !isDestroyed(); }
            void run(boolean save) {
                final java.net.URI server;
                try { server = ServerCheck.address(in.getText().toString()); }
                catch (Exception invalid) {
                    in.setError("Enter the server name and port, e.g. https://nimbus.local:8443");
                    return;
                }
                busy(true);
                help.setText("Checking Nimbus…");
                String saved = Trust.pinned(MainActivity.this, server.getHost());
                String pin = accepted != null ? accepted : saved;
                new Thread(() -> {
                    try {
                        ServerCheck.test(server, pin);
                        runOnUiThread(() -> {
                            if (!active()) return;
                            busy(false);
                            help.setText("Nimbus responded at " + server + ".");
                            if (!save) return;
                            if (accepted != null) Trust.pin(MainActivity.this, server.getHost(), accepted);
                            Trust.setServerUrl(MainActivity.this, server.toString());
                            dialog.dismiss();
                            load(null);
                        });
                    } catch (ServerCheck.Untrusted cert) {
                        runOnUiThread(() -> {
                            if (!active()) return;
                            new AlertDialog.Builder(MainActivity.this).setTitle("Verify " + server.getHost())
                                .setMessage((saved == null ? "Android cannot verify this certificate." : "The certificate has changed.")
                                    + "\nCompare this SHA-256 fingerprint with your server before trusting it.\n\n" + cert.fingerprint)
                                .setCancelable(false)
                                .setPositiveButton("Trust", (d, w) -> { accepted = cert.fingerprint; run(save); })
                                .setNegativeButton("Cancel", (d, w) -> { busy(false); help.setText("Certificate declined. No settings changed."); })
                                .show();
                        });
                    } catch (Exception failure) {
                        runOnUiThread(() -> {
                            if (!active()) return;
                            busy(false);
                            help.setText(ServerCheck.explain(failure));
                        });
                    }
                }, "Nimbus connection test").start();
            }
        }
        Check check = new Check();
        in.addTextChangedListener(new android.text.TextWatcher() {
            public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            public void onTextChanged(CharSequence s, int start, int before, int count) {}
            public void afterTextChanged(android.text.Editable s) { check.accepted = null; help.setText(instructions); }
        });
        test.setOnClickListener(v -> check.run(false));
        connect.setOnClickListener(v -> check.run(true));
    }

    private void handleSsl(SslErrorHandler h, SslError err) {
        String host = Uri.parse(err.getUrl()).getHost();
        String fp = err.getCertificate().getX509Certificate() != null ? Trust.fingerprint(err.getCertificate().getX509Certificate()) : "";
        String pin = Trust.pinned(this, host);
        if (!fp.isEmpty() && fp.equals(pin)) { h.proceed(); return; }
        String msg = (pin == null
                ? "This Nimbus server uses its own certificate. Trust it on this phone?"
                : "WARNING: the certificate changed since you last connected. Only trust it if you just changed Nimbus's address or certificate.")
                + "\n\nFingerprint:\n" + fp;
        new AlertDialog.Builder(this).setTitle(host).setMessage(msg).setCancelable(false)
                .setPositiveButton("Trust", (d, w) -> { Trust.pin(this, host, fp); h.proceed(); })
                .setNegativeButton("Cancel", (d, w) -> { h.cancel(); askForUrl("Not connected. Check the address:"); })
                .show();
    }

    private void startEvents() {
        Intent i = new Intent(this, EventService.class);
        try { startForegroundService(i); } catch (Exception ignored) {}
    }

    // Grant what the page asked for that Android allows; deny if nothing is allowed.
    private void grantAllowed(PermissionRequest req) {
        java.util.List<String> ok = new java.util.ArrayList<>();
        for (String r : req.getResources()) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r) && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) ok.add(r);
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r) && checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) ok.add(r);
        }
        if (ok.isEmpty()) req.deny(); else req.grant(ok.toArray(new String[0]));
    }

    @Override public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        if (code == REQ_MIC && pendingMic != null) {
            grantAllowed(pendingMic);
            pendingMic = null;
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (code != REQ_FILES || pendingFiles == null) return;
        Uri[] uris = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                uris = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < uris.length; i++) uris[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) uris = new Uri[]{data.getData()};
        }
        pendingFiles.onReceiveValue(uris);
        pendingFiles = null;
    }

    @Override public void onBackPressed() {
        if (web == null || !ownPage()) { browserBack(); return; }
        web.evaluateJavascript("window.nimbusSettingsBack?.() === true", handled -> {
            if (!"true".equals(handled) && !isFinishing() && !isDestroyed()) browserBack();
        });
    }
    private void browserBack() {
        if (web != null && web.canGoBack()) web.goBack(); else super.onBackPressed();
    }
    @Override protected void onResume() { super.onResume(); visible = true; web.onResume(); }
    @Override protected void onPause() { super.onPause(); visible = false; web.onPause(); CookieManager.getInstance().flush(); }

    /** Called from the Nimbus page's user menu ("App: server address"), which only shows inside this app. */
    /** Host of the page showing now; the bridge answers only Nimbus's own pages (not Google's sign-in page). */
    private volatile String pageHost = "";
    private boolean ownPage() {
        String server = Trust.serverUrl(this);
        if (server == null) return false;
        String host = Uri.parse(server).getHost();
        return host != null && host.equals(pageHost);
    }
    private class Bridge {
        @android.webkit.JavascriptInterface public void checkUpdate() { if (!ownPage()) return; runOnUiThread(() -> Updater.check(MainActivity.this, true)); }
        @android.webkit.JavascriptInterface public String version() { return String.valueOf(Updater.installedVersion(MainActivity.this)); }
        @android.webkit.JavascriptInterface public void changeServer() { if (!ownPage()) return; runOnUiThread(() -> askForUrl("Your Nimbus address:")); }
        /** Downloads (exports, file cards): the page fetches the file and hands it over; saved to Downloads, then opened. */
        @android.webkit.JavascriptInterface public void saveFile(String name, String mime, String b64) {
            if (!ownPage()) return;
            try {
                byte[] data = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
                android.content.ContentValues v = new android.content.ContentValues();
                v.put(android.provider.MediaStore.Downloads.DISPLAY_NAME, name.replaceAll("[/\\\\]", "_"));
                v.put(android.provider.MediaStore.Downloads.MIME_TYPE, mime);
                Uri uri = getContentResolver().insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                try (java.io.OutputStream out = getContentResolver().openOutputStream(uri)) { out.write(data); }
                runOnUiThread(() -> {
                    android.widget.Toast.makeText(MainActivity.this, "Saved to Downloads: " + name, android.widget.Toast.LENGTH_SHORT).show();
                    try { startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)); } catch (Exception ignored) {}
                });
            } catch (Exception e) {
                runOnUiThread(() -> android.widget.Toast.makeText(MainActivity.this, "Couldn't save " + name + ": " + e.getMessage(), android.widget.Toast.LENGTH_LONG).show());
            }
        }
    }
}
