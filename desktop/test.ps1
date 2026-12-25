# Installs NimbusSetup.exe for everyone, sets up Server mode and checks that it answers. Run as administrator on a
# throwaway Windows machine (the release workflow does).   desktop/test.ps1 <NimbusSetup.exe>
param([Parameter(Mandatory)][string]$Setup)
$ErrorActionPreference = 'Stop'
$Setup = (Resolve-Path $Setup).Path
$dir = "$env:ProgramFiles\Nimbus"; $state = "$env:ProgramData\Nimbus"; $base = 'https://localhost:8443'
function Fail($what) {
  $log = if (Test-Path "$state\service.log") { (Get-Content "$state\service.log" -Tail 20) -join '%0A' } else { 'no service.log' }
  Write-Host "::error title=Windows installer::$what%0A$log"; exit 1
}
function WaitUp($what) {
  foreach ($i in 1..60) {
    try { if ((Invoke-WebRequest "$base/api/auth-methods" -SkipCertificateCheck -TimeoutSec 3).StatusCode -eq 200) { Write-Host "ok: $what"; return } } catch { }
    Start-Sleep 1
  }
  Fail $what
}

$p = Start-Process $Setup -ArgumentList '--machine-install', "`"$dir`"", 'none' -PassThru
if (-not $p.WaitForExit(120000)) { $p.Kill(); Fail 'the install did not finish in 2 minutes' }
if ($p.ExitCode -ne 0) { Fail "the install failed with code $($p.ExitCode)" }
foreach ($f in 'node\node.exe', 'server\server.js', 'server\public\index.html') { if (-not (Test-Path "$dir\$f")) { Fail "missing $f" } }
Write-Host 'ok: installs for everyone'

# Server setup ends with a message box, so it keeps running until it is closed here.
$p = Start-Process $Setup -ArgumentList '--install-server' -PassThru
WaitUp 'Server mode answers over HTTPS'
if ((Get-Service NimbusServer).Status -ne 'Running') { Fail 'the service is not running' }
Write-Host 'ok: runs as a Windows service'
Start-Sleep 3; if (-not $p.HasExited) { $p.Kill() }

$body = @{ password = (Get-Content "$state\password.txt" -Raw).Trim() } | ConvertTo-Json
$r = Invoke-WebRequest "$base/api/login" -Method Post -Body $body -ContentType 'application/json' -SkipCertificateCheck -SessionVariable s
if ($r.StatusCode -ne 200) { Fail 'cannot sign in with the generated password' }
Invoke-WebRequest "$base/api/state" -SkipCertificateCheck -WebSession $s | Out-Null
Write-Host 'ok: signs in with the generated password'
$u = (Invoke-WebRequest "$base/api/update" -SkipCertificateCheck -WebSession $s).Content | ConvertFrom-Json
if (-not $u.version -or $u.kind -ne 'windows-server') { Fail "update status is wrong: $($u | ConvertTo-Json -Compress)" }
if (-not (Invoke-WebRequest "$base/nimbus-apk.json" -SkipCertificateCheck -WebSession $s).Content.Contains('versionCode')) { Fail 'the Android app is missing' }
Write-Host 'ok: knows its version and offers the Android app'

Restart-Service NimbusServer
WaitUp 'answers after a service restart'
Write-Host 'PASS Windows'
