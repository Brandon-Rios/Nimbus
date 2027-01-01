# Finds the fastest settings for Ajax on this PC, and saves them in start-ajax.bat (made by ajax-setup.ps1).
#   powershell -ExecutionPolicy Bypass -File ajax-tune.ps1
# Add -Context 65536 to give Ajax a bigger memory for chats: it then finds the fastest setup with that much, and saves it.
# Takes about 5 minutes. Stops Ajax first and starts it again at the end. Your current start file is kept as
# start-ajax.before-tuning.bat. Close games and other programs that use the graphics card first.
param(
  [string]$Folder = (Join-Path $env:LOCALAPPDATA 'Ajax'),
  [int]$Context = 0,        # 0: keep the context it has now
  [switch]$NoStart
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$bat = Join-Path $Folder 'start-ajax.bat'
if (-not (Test-Path $bat)) { throw "No start-ajax.bat in $Folder. Run ajax-setup.ps1 first." }
$lines = [IO.File]::ReadAllText($bat) -split "`r?`n"
$line = $lines | Where-Object { $_ -match '^"%~dp0([^"]+)"\s+(.*)$' } | Select-Object -First 1
if (-not $line) { throw 'start-ajax.bat is not the one ajax-setup.ps1 wrote.' }
$null = $line -match '^"%~dp0([^"]+)"\s+(.*)$'
$exeName = $Matches[1]; $old = $Matches[2].Trim()
$exe = Join-Path $Folder $exeName
# Everything except what is being tuned.
$base = $old -replace '\s*--no-mmproj-offload', '' -replace '\s*(-ngl|-fitt)\s+\S+', '' -replace '\s*--spec-type\s+\S+', '' -replace '\s*--spec-draft-n-max\s+\d+', ''
if ($Context) { $base = $base -replace '(^|\s)-c\s+\d+', "`$1-c $Context" -replace '\s*(-ctk|-ctv)\s+\S+', '' }
$testPort = 18099
$url = "http://127.0.0.1:$testPort"
$bench = ($base -replace '--host\s+\S+', '--host 127.0.0.1' -replace '--port\s+\d+', "--port $testPort") + ' -lv 4'

$cpuEye = '--no-mmproj-offload'           # pictures are read on the processor: slower, but frees about 1 GB on the card
$guess = { param($n) "--spec-type draft-mtp --spec-draft-n-max $n" }
$tries = @(
  @{ Name = 'Current settings';                     Flags = $null },
  @{ Name = 'Pictures on CPU';                      Flags = "$cpuEye $(& $guess 3)" },
  @{ Name = 'Pictures on CPU, use more of the card'; Flags = "$cpuEye -fitt 256 $(& $guess 3)" },
  @{ Name = 'Whole model on the card, guess 3';     Flags = "$cpuEye -ngl all $(& $guess 3)" },
  @{ Name = 'Whole model on the card, guess 2';     Flags = "$cpuEye -ngl all $(& $guess 2)" },
  @{ Name = 'Whole model on the card, no guessing'; Flags = "$cpuEye -ngl all" }
)
if ($Context) {
  $small = '-ctk q8_0 -ctv q8_0'         # chats are kept at 8 bits: half the memory on the card
  $tries = @(
    $tries[0],
    @{ Name = 'Small chat memory, no guessing';              Flags = "$cpuEye -ngl all $small" },
    @{ Name = 'Small chat memory, guess 2';                  Flags = "$cpuEye -ngl all $small $(& $guess 2)" },
    @{ Name = 'Small chat memory, part on CPU if needed';    Flags = "$cpuEye -fitt 256 $small" },
    @{ Name = 'Full chat memory, no guessing';               Flags = "$cpuEye -ngl all" }
  )
}

function Stop-Ajax {
  Get-Process llama-server -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe } | ForEach-Object { Stop-Process -Id $_.Id -Force; $null = $_.WaitForExit(15000) }
}
function Ask($text, $max) {
  $body = @{ model = 'Ajax'; max_tokens = $max; temperature = 0; messages = @(@{ role = 'user'; content = $text }) } | ConvertTo-Json -Depth 5
  (Invoke-RestMethod -Uri "$url/v1/messages" -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 120).timings
}
function Measure-Try($t) {
  $log = Join-Path $Folder 'tune.log'
  $flags = if ($null -eq $t.Flags) { ($old -replace '--host\s+\S+', '--host 127.0.0.1' -replace '--port\s+\d+', "--port $testPort") + ' -lv 4' } else { "$bench $($t.Flags)" }
  $p = Start-Process -FilePath $exe -ArgumentList $flags -WorkingDirectory $Folder -NoNewWindow -PassThru -RedirectStandardError $log -RedirectStandardOutput "$log.out"
  $r = [pscustomobject]@{ Settings = $t.Name; OnCard = '?'; Read = 0; Write = 0; Seconds = $null; Flags = $t.Flags }
  try {
    $up = $false
    for ($i = 0; $i -lt 90 -and -not $p.HasExited; $i++) {
      Start-Sleep 1
      try { if ((Invoke-RestMethod "$url/health" -TimeoutSec 2).status -eq 'ok') { $up = $true; break } } catch {}
    }
    if (-not $up) { $r.OnCard = 'did not start'; return $r }
    $null = Ask 'Say OK.' 8
    $words = 'river', 'stone', 'cloud', 'engine', 'paper', 'green', 'seven', 'window', 'market', 'signal'
    $rnd = New-Object Random 7
    $long = (1..4000 | ForEach-Object { $words[$rnd.Next(10)] }) -join ' '
    $a = Ask "$long`nReply OK." 4
    $b = Ask 'Write a Python function that parses a CSV line with quotes, then explain how it works.' 300
    $r.Read = [math]::Round($a.prompt_per_second); $r.Write = [math]::Round($b.predicted_per_second, 1)
    # A typical bot step: 2000 new words to read, 300 to write.
    $r.Seconds = [math]::Round(2000 / $a.prompt_per_second + 300 / $b.predicted_per_second, 1)
  } catch { $r.OnCard = 'failed'; return $r }
  finally {
    if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force; $null = $p.WaitForExit(15000) }
    $m = @(Select-String -Path $log -Pattern 'offloaded (\d+)/(\d+) layers' -ErrorAction SilentlyContinue) + @(Select-String -Path "$log.out" -Pattern 'offloaded (\d+)/(\d+) layers' -ErrorAction SilentlyContinue)
    if ($m.Count -and $r.OnCard -eq '?') { $g = $m[-1].Matches[0].Groups; $r.OnCard = "$($g[1].Value) of $($g[2].Value) layers" }
  }
  $r
}

Stop-Ajax
$results = @()
try {
  for ($i = 0; $i -lt $tries.Count; $i++) {
    Write-Host "[$($i + 1)/$($tries.Count)] $($tries[$i].Name)..."
    $r = Measure-Try $tries[$i]
    Write-Host "      $($r.OnCard), read $($r.Read), write $($r.Write) tokens per second"
    $results += $r
    Start-Sleep 2
  }
  $results | Format-Table Settings, OnCard, Read, Write, Seconds -AutoSize | Out-String -Width 120 | Write-Host
  $now = $results[0]
  $best = $results | Where-Object { $_.Seconds -and -not ($Context -and $null -eq $_.Flags) } | Sort-Object Seconds | Select-Object -First 1
  if (-not $best) { Write-Warning 'No setup worked. Nothing was changed.' }
  elseif ($null -eq $best.Flags -or (-not $Context -and $now.Seconds -and $best.Seconds -gt $now.Seconds * 0.97)) { Write-Host 'Your current settings are already the best (within 3%). Nothing was changed.' }
  else {
    $keep = Join-Path $Folder 'start-ajax.before-tuning.bat'
    if (-not (Test-Path $keep)) { Copy-Item $bat $keep }
    $new = "`"%~dp0$exeName`" $base $($best.Flags)"
    [IO.File]::WriteAllText($bat, (($lines | ForEach-Object { if ($_ -eq $line) { $new } else { $_ } }) -join "`r`n"), [Text.Encoding]::Default)
    Write-Host "Saved the fastest: $($best.Settings).$(if ($Context) { " Context: $Context." })"
  }
} finally {
  Remove-Item (Join-Path $Folder 'tune.log'), (Join-Path $Folder 'tune.log.out') -ErrorAction SilentlyContinue
  if (-not $NoStart) { Write-Host 'Starting Ajax again.'; Start-Process -FilePath $bat -WorkingDirectory $Folder }
}
