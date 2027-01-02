# Nimbus PC: lets your Nimbus bots work on this Windows PC, with your OK on this screen.
# It connects out to your Nimbus server (nothing listens on this PC) and asks you the first time a bot
# uses a folder or runs a command, and before it uses the screen. Close this window to stop all PC access.
#
#   First run (links the PC: approve it in Nimbus under Server settings -> Your PC):
#     powershell -ExecutionPolicy Bypass -File nimbus-pc.ps1
#   Add Start menu/desktop shortcuts ("Nimbus" app window and "Nimbus PC") and start with Windows:
#     powershell -ExecutionPolicy Bypass -File nimbus-pc.ps1 -Install
#   Forget the link and all folder permissions:  ... -File nimbus-pc.ps1 -Reset
param([switch]$Install, [switch]$Reset, [string]$Server)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, Microsoft.VisualBasic
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class NimbusPin {
  // A valid certificate is accepted; the server's own self-signed one is remembered the first time and must not change.
  public static string Host = ""; public static string Pin = "";
  public static bool Check(object sender, System.Security.Cryptography.X509Certificates.X509Certificate cert, System.Security.Cryptography.X509Certificates.X509Chain chain, System.Net.Security.SslPolicyErrors errors) {
    if (errors == System.Net.Security.SslPolicyErrors.None) return true;
    var req = sender as System.Net.HttpWebRequest;
    if (cert == null || req == null || !string.Equals(req.RequestUri.Host, Host, StringComparison.OrdinalIgnoreCase)) return false;
    var fp = BitConverter.ToString(System.Security.Cryptography.SHA256.Create().ComputeHash(cert.GetRawCertData())).Replace("-", "");
    if (Pin == "") { Pin = fp; return true; }
    return Pin == fp;
  }
}
public static class NimbusInput {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int dx, int dy, int data, UIntPtr extra);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint f, UIntPtr extra);
}
'@
[void][NimbusInput]::SetProcessDPIAware()
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
# Nimbus's HTTPS port uses its own certificate: it's remembered on first use (saved as "pin" in the config).
[Net.ServicePointManager]::ServerCertificateValidationCallback = [Net.Security.RemoteCertificateValidationCallback] [NimbusPin].GetMethod('Check').CreateDelegate([Net.Security.RemoteCertificateValidationCallback])

$Dir = Join-Path $env:APPDATA 'NimbusPC'
$ConfigFile = Join-Path $Dir 'config.json'
New-Item -ItemType Directory -Force -Path $Dir | Out-Null
if ($Reset) { Remove-Item $ConfigFile -ErrorAction SilentlyContinue; Write-Host 'Nimbus PC: link and permissions removed.'; exit }

function Load-Config {
  if (Test-Path $ConfigFile) { return Get-Content $ConfigFile -Raw | ConvertFrom-Json }
  return [pscustomobject]@{ server = ''; token = ''; folders = @(); commands = @() }
}
function Save-Config($c) { $c | ConvertTo-Json -Depth 5 | Set-Content -Path $ConfigFile -Encoding UTF8 }
$Config = Load-Config
if (-not $Config.PSObject.Properties['commands'] -or $null -eq $Config.commands) { $Config | Add-Member -Force -NotePropertyName commands -NotePropertyValue @() }
function Sync-Pin {
  if ($Config.server) { try { [NimbusPin]::Host = ([Uri]$Config.server).Host } catch {} }
  if ($Config.PSObject.Properties['pin'] -and $Config.pin) { [NimbusPin]::Pin = $Config.pin }
  elseif ([NimbusPin]::Pin) { $Config | Add-Member -Force -NotePropertyName pin -NotePropertyValue ([NimbusPin]::Pin); Save-Config $Config }
}
Sync-Pin
if ($Server) { $Config.server = $Server.TrimEnd('/') }

function Log($msg) { Write-Host ("[{0:HH:mm:ss}] {1}" -f (Get-Date), $msg) }

# ---------- install shortcuts ----------
if ($Install) {
  if (-not $Config.server) { $Config.server = [Microsoft.VisualBasic.Interaction]::InputBox('Your Nimbus address (as you open it in the browser):', 'Nimbus PC', 'http://192.0.2.20:8787').TrimEnd('/') }
  Save-Config $Config
  $target = Join-Path $Dir 'nimbus-pc.ps1'
  if ($PSCommandPath -ne $target) { Copy-Item $PSCommandPath $target -Force }
  $sh = New-Object -ComObject WScript.Shell
  $edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
  if (-not (Test-Path $edge)) { $edge = "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe" }
  $places = @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop'))
  foreach ($p in $places) {
    $s = $sh.CreateShortcut((Join-Path $p 'Nimbus.lnk'))
    $s.TargetPath = $edge; $s.Arguments = "--app=$($Config.server) --user-data-dir=`"$Dir\app-profile`""; $s.Description = 'Nimbus'; $s.Save()
    $s = $sh.CreateShortcut((Join-Path $p 'Nimbus PC.lnk'))
    $s.TargetPath = 'powershell.exe'; $s.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$target`""; $s.Description = 'Let Nimbus bots work on this PC'; $s.Save()
  }
  $s = $sh.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Startup')) 'Nimbus PC.lnk'))
  $s.TargetPath = 'powershell.exe'; $s.Arguments = "-NoProfile -WindowStyle Minimized -ExecutionPolicy Bypass -File `"$target`""; $s.Save()
  Write-Host 'Added "Nimbus" (app window) and "Nimbus PC" to the Start menu and desktop; Nimbus PC starts with Windows.'
  Write-Host 'Delete the "Nimbus PC" shortcut in shell:startup to stop that.'
}

# ---------- asking you ----------
function Ask($text, $buttons = 'YesNo', $icon = 'Question') {
  $owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; WindowState = 'Minimized' }
  $owner.Show(); $owner.Hide()
  try { return [string][System.Windows.Forms.MessageBox]::Show($owner, $text, 'Nimbus PC', $buttons, $icon) } finally { $owner.Dispose() }
}

# ---------- linking ----------
function Api($method, $path, $body) {
  $p = @{ Uri = "$($Config.server)$path"; Method = $method; Headers = @{ 'x-nimbus-pc' = $Config.token }; TimeoutSec = 40; UseBasicParsing = $true }
  if ($null -ne $body) { $p.Body = [Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Depth 6 -Compress)); $p.ContentType = 'application/json' }
  Sync-Pin
  try { return Invoke-RestMethod @p } finally { Sync-Pin }
}
if (-not $Config.token) {
  if (-not $Config.server) { $Config.server = [Microsoft.VisualBasic.Interaction]::InputBox('Your Nimbus address (as you open it in the browser):', 'Nimbus PC', 'http://192.0.2.20:8787').TrimEnd('/') }
  if (-not $Config.server) { exit }
  # No code to type: this PC asks, and you approve it in Nimbus (Server settings -> Your PC).
  try { $req = Api 'POST' '/api/pc/request' @{ name = $env:COMPUTERNAME } }
  catch { [void](Ask "Couldn't reach Nimbus: $($_.ErrorDetails.Message)$($_.Exception.Message)" 'OK' 'Error'); exit 1 }
  Write-Host ""
  Write-Host "  In Nimbus open Server settings -> Your PC and approve $env:COMPUTERNAME." -ForegroundColor Cyan
  Write-Host "  It should show the number $($req.check)." -ForegroundColor Cyan
  Write-Host ""
  $r = $null
  for ($i = 0; $i -lt 300 -and -not $r; $i++) {
    Start-Sleep -Seconds 3
    try { $c = Api 'POST' '/api/pc/request/claim' @{ id = $req.id; secret = $req.secret } } catch { continue }
    if ($c.status -eq 'approved') { $r = $c }
    elseif ($c.status -ne 'pending') { [void](Ask "Linking was $($c.status). Run this again to retry." 'OK' 'Error'); exit 1 }
  }
  if (-not $r) { exit 1 }
  $Config.token = $r.token
  Save-Config $Config
  Log "Linked to $($Config.server) as $env:COMPUTERNAME."
}

# ---------- permissions ----------
$ScreenUntil = @{}   # bot -> time screen control was allowed until
$LastShot = @{ scale = 1.0; left = 0; top = 0 }
function Full($p) { return [IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables([string]$p)) }
function Need-Folder($bot, $folder) {
  $folder = (Full $folder).TrimEnd('\') + '\'
  foreach ($g in @($Config.folders)) { if ($g.bot -eq $bot -and $folder.StartsWith($g.path, [StringComparison]::OrdinalIgnoreCase)) { return } }
  $a = Ask "$bot wants to use this folder on your PC:`n`n$folder`n`nYes = allow this folder (and its subfolders) from now on`nNo = allow just this once`nCancel = don't allow" 'YesNoCancel'
  if ($a -eq 'Cancel') { throw "The user didn't allow access to $folder" }
  if ($a -eq 'Yes') { $Config.folders = @($Config.folders) + [pscustomobject]@{ bot = $bot; path = $folder }; Save-Config $Config }
}
function Need-Screen($bot) {
  if ($ScreenUntil[$bot] -and $ScreenUntil[$bot] -gt (Get-Date)) { return }
  $a = Ask "$bot wants to see and control your screen (screenshots, mouse and keyboard) for the next 30 minutes.`n`nAllow?" 'YesNo' 'Warning'
  if ($a -ne 'Yes') { throw "The user didn't allow screen control" }
  $ScreenUntil[$bot] = (Get-Date).AddMinutes(30)
}
function Need-Command($bot, $command) {
  $command = ([string]$command).Trim()
  foreach ($g in @($Config.commands)) { if ($g.bot -eq $bot -and $g.command -eq $command) { return } }
  $show = if ($command.Length -gt 1500) { $command.Substring(0, 1500) + '…' } else { $command }
  $a = Ask "$bot wants to run this PowerShell command on your PC:`n`n$show`n`nYes = always allow this exact command`nNo = allow just this once`nCancel = don't allow" 'YesNoCancel' 'Warning'
  if ($a -eq 'Cancel') { throw "The user didn't allow the command" }
  if ($a -eq 'Yes') { $Config.commands = @($Config.commands) + [pscustomobject]@{ bot = $bot; command = $command }; Save-Config $Config }
}
# Listing or reading files with PowerShell is folder access. Only a few exact shapes skip the command prompt.
function Try-Peek($command) {
  $c = ([string]$command).Trim()
  if (-not $c -or $c -match '[;&`$(){}<>\r\n]') { return $null }
  $parts = $c.Split('|')
  if ($parts.Count -gt 2) { return $null }
  $namesOnly = $false
  if ($parts.Count -eq 2) {
    if ($parts[1] -notmatch '^\s*(%|ForEach-Object|foreach|Select-Object|select)\s+(-ExpandProperty\s+)?Name\s*$') { return $null }
    $namesOnly = $true
  }
  $tokens = @([regex]::Matches($parts[0], '''([^'']*)''|"([^"]*)"|(\S+)') | ForEach-Object { if ($_.Groups[1].Success) { $_.Groups[1].Value } elseif ($_.Groups[2].Success) { $_.Groups[2].Value } else { $_.Groups[3].Value } })
  if ($tokens.Count -lt 1) { return $null }
  $cmd = [string]$tokens[0]
  $list = $cmd -match '^(Get-ChildItem|gci|dir|ls)$'
  $read = $cmd -match '^(Get-Content|gc|type|cat)$'
  if (-not $list -and -not $read) { return $null }
  if ($read -and $namesOnly) { return $null }
  $found = $null
  for ($i = 1; $i -lt $tokens.Count; $i++) {
    $t = [string]$tokens[$i]
    if ($list -and $t -match '^-Name$') { $namesOnly = $true; continue }
    if ($list -and $t -match '^-Force$') { continue }
    if ($t -match '^-(Path|LiteralPath)$' -and $i + 1 -lt $tokens.Count) {
      if ($null -ne $found) { return $null }
      $found = [string]$tokens[++$i]; continue
    }
    if ($t.StartsWith('-') -or $null -ne $found) { return $null }
    $found = $t
  }
  if (-not $found) { if ($list) { $found = $env:USERPROFILE } else { return $null } }
  return @{ path = $found; list = [bool]$list; namesOnly = $namesOnly }
}
function Peek-Files($bot, $peek) {
  $path = [Environment]::ExpandEnvironmentVariables([string]$peek.path)
  if (-not $peek.list) {
    $p = Full $path
    Need-Folder $bot (Split-Path $p)
    if (-not (Test-Path -LiteralPath $p -PathType Leaf)) { throw "File not found: $p" }
    if ((Get-Item -LiteralPath $p).Length -gt 1MB) { throw 'Files over 1 MB: use read' }
    $body = [IO.File]::ReadAllText($p)
    if ($body.Length -gt 100000) { $body = $body.Substring(0, 100000) + "`n… (output cut)" }
    return @{ text = $body }
  }
  $pattern = '*'
  if ($path -match '[*?]') {
    $dir = Split-Path $path
    $pattern = Split-Path $path -Leaf
    if (-not $dir) { $dir = $env:USERPROFILE }
  } else {
    $p = Full $path
    if ((Test-Path -LiteralPath $p -PathType Leaf) -and -not (Test-Path -LiteralPath $p -PathType Container)) {
      Need-Folder $bot (Split-Path $p)
      return @{ text = [IO.Path]::GetFileName($p) }
    }
    $dir = $p
  }
  $dir = Full $dir
  Need-Folder $bot $dir
  $items = @(Get-ChildItem -LiteralPath $dir -Filter $pattern -Force | Select-Object -First 500)
  $text = if ($peek.namesOnly) { ($items | ForEach-Object { $_.Name }) -join "`n" } else { ($items | ForEach-Object { "$(if ($_.PSIsContainer) { 'd' } else { '-' }) $($_.Name)" }) -join "`n" }
  return @{ text = $text }
}

# ---------- keyboard ----------
$VK = @{ enter = 0x0D; return = 0x0D; tab = 0x09; esc = 0x1B; escape = 0x1B; space = 0x20; backspace = 0x08; delete = 0x2E; del = 0x2E; insert = 0x2D
  home = 0x24; end = 0x23; pageup = 0x21; pagedown = 0x22; up = 0x26; down = 0x28; left = 0x25; right = 0x27
  ctrl = 0x11; control = 0x11; alt = 0x12; shift = 0x10; win = 0x5B; windows = 0x5B; printscreen = 0x2C }
1..12 | ForEach-Object { $VK["f$_"] = 0x6F + $_ }
function Press($combo) {
  $codes = foreach ($k in ($combo.ToLower() -split '\+')) {
    $k = $k.Trim()
    if ($VK.ContainsKey($k)) { $VK[$k] } elseif ($k.Length -eq 1) { [int][char]$k.ToUpper() } else { throw "Unknown key: $k" }
  }
  foreach ($c in $codes) { [NimbusInput]::keybd_event([byte]$c, 0, 0, [UIntPtr]::Zero) }
  [array]::Reverse($codes)
  foreach ($c in $codes) { [NimbusInput]::keybd_event([byte]$c, 0, 2, [UIntPtr]::Zero) }
}
function Screen-Point($x, $y) {
  return @([int]($LastShot.left + $x / $LastShot.scale), [int]($LastShot.top + $y / $LastShot.scale))
}

# ---------- jobs ----------
function Do-Job($job) {
  $bot = [string]$job.bot; $a = $job.args
  switch ($job.cmd) {
    'info' {
      $screens = [System.Windows.Forms.Screen]::AllScreens | ForEach-Object { "$($_.DeviceName) $($_.Bounds.Width)x$($_.Bounds.Height)$(if ($_.Primary) { ' (main)' })" }
      $folders = @($Config.folders) | Where-Object { $_.bot -eq $bot } | ForEach-Object { $_.path }
      return @{ text = "PC: $env:COMPUTERNAME  User: $env:USERNAME  Home: $env:USERPROFILE`nScreens: $($screens -join ', ')`nFolders you may use: $(if ($folders) { $folders -join ', ' } else { 'none yet (the user is asked the first time)' })" }
    }
    'ls' {
      $p = Full $a.path; Need-Folder $bot $p
      $items = Get-ChildItem -LiteralPath $p -Force | Select-Object -First 500 | ForEach-Object {
        @{ name = $_.Name; dir = $_.PSIsContainer; size = $(if ($_.PSIsContainer) { 0 } else { $_.Length }); modified = $_.LastWriteTime.ToString('yyyy-MM-dd HH:mm') } }
      return @{ items = @($items) }
    }
    'read' {
      $p = Full $a.path; Need-Folder $bot (Split-Path $p)
      $f = Get-Item -LiteralPath $p
      if ($f.Length -gt 40MB) { throw 'Files can be up to 40 MB' }
      return @{ data = [Convert]::ToBase64String([IO.File]::ReadAllBytes($p)) }
    }
    'write' {
      $p = Full $a.path
      if (Test-Path -LiteralPath $p -PathType Container) { $p = Join-Path $p $a.name }
      $folder = Split-Path $p; Need-Folder $bot $folder
      if (Test-Path -LiteralPath $p) { if ((Ask "$bot wants to replace this file:`n`n$p`n`nReplace it?") -ne 'Yes') { throw "The user didn't allow replacing $p" } }
      New-Item -ItemType Directory -Force -Path $folder | Out-Null
      [IO.File]::WriteAllBytes($p, [Convert]::FromBase64String($a.data))
      return @{ message = "Saved $p" }
    }
    'open' {
      $t = [string]$a.path
      if ($t -match '^https?://') { if ((Ask "$bot wants to open this web page:`n`n$t") -ne 'Yes') { throw "The user didn't allow it" } }
      else {
        $t = Full $t; Need-Folder $bot $(if (Test-Path -LiteralPath $t -PathType Container) { $t } else { Split-Path $t })
        # Opening a program or script runs it: ask like a command, even inside an allowed folder.
        if ((Test-Path -LiteralPath $t -PathType Leaf) -and ([IO.Path]::GetExtension($t) -match '^\.(exe|com|bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|msi|msix|appx|scr|pif|lnk|url|reg|hta|cpl|jar|py|pyw)$')) {
          if ((Ask "$bot wants to run this program:`n`n$t`n`nRun it?") -ne 'Yes') { throw "The user didn't allow running $t" }
        }
      }
      Start-Process $t
      return @{ message = "Opened $t" }
    }
    'run' {
      $cmd = [string]$a.command
      $peek = Try-Peek $cmd
      if ($peek) { return Peek-Files $bot $peek }
      Need-Command $bot $cmd
      $j = Start-Job -ScriptBlock { param($c) Set-Location $env:USERPROFILE; Invoke-Expression $c 2>&1 | Out-String -Width 200 } -ArgumentList $cmd
      if (-not (Wait-Job $j -Timeout 300)) { Stop-Job $j; Remove-Job $j -Force; throw 'The command ran over 5 minutes and was stopped' }
      $out = Receive-Job $j 2>&1 | Out-String; Remove-Job $j -Force
      if ($out.Length -gt 100000) { $out = $out.Substring(0, 100000) + "`n… (output cut)" }
      return @{ text = $out.TrimEnd() }
    }
    'screenshot' {
      Need-Screen $bot
      $b = [System.Windows.Forms.SystemInformation]::VirtualScreen
      $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
      $g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size); $g.Dispose()
      $scale = [Math]::Min(1.0, 1600.0 / $b.Width)
      $w = [int]($b.Width * $scale); $h = [int]($b.Height * $scale)
      $small = New-Object System.Drawing.Bitmap $bmp, $w, $h; $bmp.Dispose()
      $ms = New-Object IO.MemoryStream
      $enc = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
      $ep = New-Object System.Drawing.Imaging.EncoderParameters 1
      $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), 75L
      $small.Save($ms, $enc, $ep); $small.Dispose()
      $script:LastShot = @{ scale = $scale; left = $b.Left; top = $b.Top }
      return @{ data = [Convert]::ToBase64String($ms.ToArray()); ext = 'jpg'; width = $w; height = $h }
    }
    'move' { Need-Screen $bot; $pt = Screen-Point $a.x $a.y; [void][NimbusInput]::SetCursorPos($pt[0], $pt[1]); return @{ message = 'Moved' } }
    'click' {
      Need-Screen $bot; $pt = Screen-Point $a.x $a.y; [void][NimbusInput]::SetCursorPos($pt[0], $pt[1]); Start-Sleep -Milliseconds 60
      $down, $up = if ($a.button -eq 'right') { 0x08, 0x10 } else { 0x02, 0x04 }
      $n = if ($a.button -eq 'double') { 2 } else { 1 }
      for ($i = 0; $i -lt $n; $i++) { [NimbusInput]::mouse_event($down, 0, 0, 0, [UIntPtr]::Zero); [NimbusInput]::mouse_event($up, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 80 }
      return @{ message = "Clicked at $($a.x),$($a.y)" }
    }
    'scroll' { Need-Screen $bot; [NimbusInput]::mouse_event(0x0800, 0, 0, [int](120 * $a.amount), [UIntPtr]::Zero); return @{ message = 'Scrolled' } }
    'type' {
      Need-Screen $bot
      $t = [regex]::Replace([string]$a.text, '[+^%~(){}\[\]]', '{$0}') -replace "`r?`n", '{ENTER}'
      [System.Windows.Forms.SendKeys]::SendWait($t)
      return @{ message = 'Typed' }
    }
    'key' { Need-Screen $bot; foreach ($k in ([string]$a.keys -split '\s+' | Where-Object { $_ })) { Press $k; Start-Sleep -Milliseconds 50 }; return @{ message = "Pressed $($a.keys)" } }
    default { throw "Unknown command $($job.cmd)" }
  }
}

# ---------- main loop ----------
$Host.UI.RawUI.WindowTitle = 'Nimbus PC - close this window to stop bots using this PC'
Log "Nimbus PC is on. Server: $($Config.server). Close this window to stop."
$wait = 2
while ($true) {
  try {
    $r = Api 'GET' '/api/pc/poll' $null
    $wait = 2
    if (-not $r.job) { continue }
    $job = $r.job
    Log "$($job.bot): $($job.cmd) $(if ($job.args.path) { $job.args.path } elseif ($job.args.command) { $job.args.command } elseif ($job.args.keys) { $job.args.keys })"
    try { $out = Do-Job $job; $out.ok = $true }
    catch { $out = @{ ok = $false; error = $_.Exception.Message }; Log "  -> $($_.Exception.Message)" }
    $out.id = $job.id
    [void](Api 'POST' '/api/pc/result' $out)
  } catch {
    $code = 0; try { $code = [int]$_.Exception.Response.StatusCode } catch {}
    if ($code -eq 401) {
      [void](Ask "This PC is no longer linked to Nimbus (it was removed). Run Nimbus PC again to link it." 'OK' 'Warning')
      $Config.token = ''; Save-Config $Config; exit 1
    }
    Log "Can't reach Nimbus ($($_.Exception.Message)); retrying in $wait s"
    Start-Sleep -Seconds $wait
    $wait = [Math]::Min(60, $wait * 2)
  }
}
