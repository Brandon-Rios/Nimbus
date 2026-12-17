namespace NimbusDesktop;

static class ServerDialog
{
    // Return a candidate only after an explicit Connect/Save and a fresh successful check.
    public static string Ask(Form owner, Config cfg, string initial, string error = null, bool editing = false)
    {
        using var dialog = new Welcome("Nimbus connection");
        using var cancel = new CancellationTokenSource();
        dialog.Copy(error == null ? "NIMBUS   /   CLIENT" : "CONNECTION  /  " + error, 22, 30, 10, true);
        dialog.Copy(error != null ? "Can’t reach Nimbus" : editing ? "Server address" : "Connect to Nimbus", 53, 55, 22, true);
        var address = new TextBox { Left = 310, Top = 121, Width = 407, Text = initial, Font = new Font("Segoe UI", 12) };
        dialog.Controls.Add(address);
        var help = "Enter the full address you use in your browser, including any port.";
        var status = dialog.Copy(help, 165, 98, 10);
        var normal = status.ForeColor;
        var hint = Setup.DownloadOrigin;
        Button suggestion = null;
        if (hint.Length > 0 && hint != initial)
        {
            dialog.Copy(hint, 260, 31, 10);
            suggestion = dialog.ActionButton("Use download address", 310, 293, 210, false, 36);
            suggestion.Click += (_, _) => address.Text = hint;
        }
        if (editing) dialog.ActionButton("Open in browser", 531, 293, 186, false, 36).Click += (_, _) =>
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(cfg.Server) { UseShellExecute = true });
        var test = dialog.ActionButton("Test connection", 310, 364, 185);
        var connect = dialog.ActionButton("", 506, 364, 211, true);
        string result = null, accepted = null;
        void Reset()
        {
            accepted = null;
            status.ForeColor = normal;
            status.Text = help;
            connect.Text = !editing ? "Connect" : address.Text.Trim() == cfg.Server ? "Retry" : "Save and restart";
        }
        Reset();
        address.TextChanged += (_, _) => Reset();
        dialog.FormClosing += (_, _) => cancel.Cancel();
        dialog.AcceptButton = connect;
        async Task Check(bool save)
        {
            if (!test.Enabled) return;
            test.Enabled = connect.Enabled = address.Enabled = false;
            if (suggestion != null) suggestion.Enabled = false;
            status.ForeColor = normal;
            status.Text = "Checking Nimbus…";
            try
            {
                var next = ServerCheck.Address(address.Text);
                var host = new Uri(next).Host.ToLowerInvariant();
                string pin;
                lock (cfg.Pins) cfg.Pins.TryGetValue(host, out pin);
                try { await ServerCheck.Test(next, accepted ?? pin, cancel.Token); }
                catch (ServerCheck.Untrusted cert)
                {
                    if (cancel.IsCancellationRequested) return;
                    var message = pin == null ? "Windows cannot verify this certificate." : "The saved certificate has changed.";
                    if (MessageBox.Show(dialog, $"{message} Compare the SHA-256 fingerprint with the server before trusting {host}.\n\n{cert.Fingerprint}\n\nTrust this certificate?",
                        "Verify Nimbus server", MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes)
                        throw new IOException("Certificate not accepted. No settings changed.");
                    accepted = cert.Fingerprint;
                    await ServerCheck.Test(next, accepted, cancel.Token);
                }
                if (cancel.IsCancellationRequested) return;
                status.ForeColor = Color.FromArgb(15, 113, 77);
                status.Text = $"Nimbus responded at {next}.";
                if (!save) return;
                if (editing && next != cfg.Server && MessageBox.Show(dialog, $"Connect to {next}? You’ll need to sign in and link this PC again.",
                    "Change server", MessageBoxButtons.OKCancel) != DialogResult.OK) return;
                if (accepted != null) { lock (cfg.Pins) cfg.Pins[host] = accepted; cfg.Save(); }
                result = next;
                dialog.DialogResult = DialogResult.OK;
            }
            catch (Exception ex)
            {
                if (!cancel.IsCancellationRequested) {
                    status.ForeColor = Color.FromArgb(170, 39, 57);
                    status.Text = ex.Message;
                }
            }
            finally
            {
                if (!cancel.IsCancellationRequested) {
                    test.Enabled = connect.Enabled = address.Enabled = true;
                    if (suggestion != null) suggestion.Enabled = true;
                }
            }
        }
        test.Click += async (_, _) => await Check(false);
        connect.Click += async (_, _) => await Check(true);
        return dialog.ShowDialog(owner) == DialogResult.OK ? result : null;
    }
}
