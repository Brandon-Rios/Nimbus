# Sets up Ajax (https://data.pewdiepie.com) on a Windows PC as a local model host for Nimbus.
# Downloads llama.cpp and the 4-bit model (about 7 GB), checks every file, and writes start-ajax.bat.
#   powershell -ExecutionPolicy Bypass -File ajax-setup.ps1 -NimbusIp <address of the Nimbus server>
# Bots with their own computer connect from the machine that runs those: add it after a comma, without a space.
# Safe to run again: finished downloads are kept.
param(
  [Parameter(Mandatory = $true)][ValidatePattern('^\d{1,3}(\.\d{1,3}){3}(,\d{1,3}(\.\d{1,3}){3})*$')][string]$NimbusIp,
  [string]$Folder = (Join-Path $env:LOCALAPPDATA 'Ajax'),
  [int]$Port = 8080,
  [int]$Context = 0,        # 0: 64K with 10 GB or more of graphics memory, else 32K (the least bots need)
  [switch]$NoFirewall
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$tag = 'b13880'             # the llama.cpp build this was tested with
$llamaUrl = "https://github.com/ggml-org/llama.cpp/releases/download/$tag"
$modelUrl = 'https://huggingface.co/pewdsiepie/Ajax-9B-GGUF/resolve/main'

function Get-Checked($url, $file, $sha) {
  if ((Test-Path $file) -and (Get-FileHash $file -Algorithm SHA256).Hash -eq $sha) { Write-Host "  have $(Split-Path $file -Leaf)"; return }
  Write-Host "  downloading $(Split-Path $file -Leaf)"
  & curl.exe -fL --retry 5 -C - --progress-bar -o "$file.part" $url
  if ($LASTEXITCODE) { throw "Download failed: $url. Run this script again to carry on." }
  if ((Get-FileHash "$file.part" -Algorithm SHA256).Hash -ne $sha) { Remove-Item "$file.part"; throw "Checksum mismatch: $file. Run this script again." }
  Move-Item -Force "$file.part" $file
}

# Which graphics card? NVIDIA gets a CUDA build that its driver supports; anything else gets Vulkan.
$vram = 0; $cuda = $null
$smi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
if ($smi) {
  $vram = [int](& $smi.Source --query-gpu=memory.total --format=csv,noheader,nounits | Select-Object -First 1)
  $text = (& $smi.Source) -join "`n"
  if ($text -match 'CUDA[^:\n]*Version:\s*(\d+\.\d+)') { $cuda = [version]$Matches[1] }
}
if ($cuda -ge [version]'13.5') {
  $zips = [ordered]@{ "llama-$tag-bin-win-cuda-13.5-x64.zip" = '321d23e11ac644eafd57675c3231d8e9f42090294a9b9e3e90b0084c00bd594a'
                      'cudart-llama-bin-win-cuda-13.5-x64.zip' = 'c2bf4cc202bfbaaa7a0b75f5082457c3811326947bb216059b72839d844e9cba' }
} elseif ($cuda -ge [version]'12.4') {
  $zips = [ordered]@{ "llama-$tag-bin-win-cuda-12.4-x64.zip" = '657ff47fece15f540d82dc7cd4fd351bb186a112566e87fd7976cf2e15195eba'
                      'cudart-llama-bin-win-cuda-12.4-x64.zip' = '8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6' }
} else {
  $zips = [ordered]@{ "llama-$tag-bin-win-vulkan-x64.zip" = '7cdfd16bd222b31295d97ef27154d55a0604b097fa6231e773dd00152900b95a' }
}
if (-not $Context) { $Context = if ($vram -ge 10000) { 65536 } else { 32768 } }
Write-Host "Graphics memory: $(if ($vram) { "$vram MB" } else { 'unknown' }). Build: $(@($zips.Keys)[0]). Context: $Context."

$bin = Join-Path $Folder 'llama'
New-Item -ItemType Directory -Force $Folder, $bin | Out-Null
foreach ($z in $zips.Keys) {
  $zip = Join-Path $Folder $z
  Get-Checked "$llamaUrl/$z" $zip $zips[$z]
  Expand-Archive -Force $zip $bin
}
$server = Get-ChildItem $bin -Recurse -Filter 'llama-server*' | Where-Object { $_.Name -match '^llama-server(\.exe)?$' } | Select-Object -First 1
if (-not $server) { throw 'llama-server was not in the download.' }

Get-Checked "$modelUrl/ajax-adapter-f32.gguf"    (Join-Path $Folder 'ajax-adapter-f32.gguf')    '9829109f27c7cd01a9ab11e3e9a1a4d8ed1b000d776d373aad05aec43428184f'
Get-Checked "$modelUrl/mmproj-ajax-f16.gguf"     (Join-Path $Folder 'mmproj-ajax-f16.gguf')     'c8cdf77cfff9640da21570a7cd9a520eba6385d38f4fd825a3b1a9c6dde16ec9'
Get-Checked "$modelUrl/ajax-base-Q4_K_M.gguf"    (Join-Path $Folder 'ajax-base-Q4_K_M.gguf')    '0484bdb9ce47c5ffc3f2bdee86c1a7a6a91ae3b31a1563baf73d707160b63723'

# Ajax's own chat template, with two changes: it accepts system messages in the middle of a chat, and the results of
# Claude Code's tool search. Claude Code, which runs Nimbus's bots, sends both, and the original answers them with an error 500.
$template = @'
{%- set image_count = namespace(value=0) %}
{%- set video_count = namespace(value=0) %}
{%- macro render_content(content, do_vision_count, is_system_content=false) %}
    {%- if content is string %}
        {{- content }}
    {%- elif content is iterable and content is not mapping %}
        {%- for item in content %}
            {%- if 'image' in item or 'image_url' in item or item.type == 'image' %}
                {%- if is_system_content %}
                    {{- raise_exception('System message cannot contain images.') }}
                {%- endif %}
                {%- if do_vision_count %}
                    {%- set image_count.value = image_count.value + 1 %}
                {%- endif %}
                {%- if add_vision_id %}
                    {{- 'Picture ' ~ image_count.value ~ ': ' }}
                {%- endif %}
                {{- '<|vision_start|><|image_pad|><|vision_end|>' }}
            {%- elif 'video' in item or item.type == 'video' %}
                {%- if is_system_content %}
                    {{- raise_exception('System message cannot contain videos.') }}
                {%- endif %}
                {%- if do_vision_count %}
                    {%- set video_count.value = video_count.value + 1 %}
                {%- endif %}
                {%- if add_vision_id %}
                    {{- 'Video ' ~ video_count.value ~ ': ' }}
                {%- endif %}
                {{- '<|vision_start|><|video_pad|><|vision_end|>' }}
            {%- elif 'text' in item %}
                {{- item.text }}
            {%- elif item.type == 'tool_reference' %}
                {{- 'The tool ' ~ item.name ~ ' is ready. Call it now.\n' }}
            {%- else %}
                {{- raise_exception('Unexpected item type in content.') }}
            {%- endif %}
        {%- endfor %}
    {%- elif content is none or content is undefined %}
        {{- '' }}
    {%- else %}
        {{- raise_exception('Unexpected content type.') }}
    {%- endif %}
{%- endmacro %}
{%- if not messages %}
    {{- raise_exception('No messages provided.') }}
{%- endif %}
{%- if tools and tools is iterable and tools is not mapping %}
    {{- '<|im_start|>system\n' }}
    {{- "# Tools\n\nYou have access to the following functions:\n\n<tools>" }}
    {%- for tool in tools %}
        {{- "\n" }}
        {{- tool | tojson }}
    {%- endfor %}
    {{- "\n</tools>" }}
    {{- '\n\nIf you choose to call a function ONLY reply in the following format with NO suffix:\n\n<tool_call>\n<function=example_function_name>\n<parameter=example_parameter_1>\nvalue_1\n</parameter>\n<parameter=example_parameter_2>\nThis is the value for the second parameter\nthat can span\nmultiple lines\n</parameter>\n</function>\n</tool_call>\n\n<IMPORTANT>\nReminder:\n- Function calls MUST follow the specified format: an inner <function=...></function> block must be nested within <tool_call></tool_call> XML tags\n- Required parameters MUST be specified\n- You may provide optional reasoning for your function call in natural language BEFORE the function call, but NOT after\n- If there is no function call available, answer the question like normal with your current knowledge and do not tell the user about function calls\n</IMPORTANT>' }}
    {%- if messages[0].role == 'system' %}
        {%- set content = render_content(messages[0].content, false, true)|trim %}
        {%- if content %}
            {{- '\n\n' + content }}
        {%- endif %}
    {%- endif %}
    {{- '<|im_end|>\n' }}
{%- else %}
    {%- if messages[0].role == 'system' %}
        {%- set content = render_content(messages[0].content, false, true)|trim %}
        {{- '<|im_start|>system\n' + content + '<|im_end|>\n' }}
    {%- endif %}
{%- endif %}
{%- set ns = namespace(multi_step_tool=true, last_query_index=messages|length - 1) %}
{%- for message in messages[::-1] %}
    {%- set index = (messages|length - 1) - loop.index0 %}
    {%- if ns.multi_step_tool and message.role == "user" %}
        {%- set content = render_content(message.content, false)|trim %}
        {%- if not(content.startswith('<tool_response>') and content.endswith('</tool_response>')) %}
            {%- set ns.multi_step_tool = false %}
            {%- set ns.last_query_index = index %}
        {%- endif %}
    {%- endif %}
{%- endfor %}
{%- if ns.multi_step_tool %}
    {{- raise_exception('No user query found in messages.') }}
{%- endif %}
{%- for message in messages %}
    {%- set content = render_content(message.content, true)|trim %}
    {%- if message.role == "system" %}
        {%- if not loop.first %}
            {{- '<|im_start|>system\n' + content + '<|im_end|>\n' }}
        {%- endif %}
    {%- elif message.role == "user" %}
        {{- '<|im_start|>' + message.role + '\n' + content + '<|im_end|>' + '\n' }}
    {%- elif message.role == "assistant" %}
        {%- set reasoning_content = '' %}
        {%- if message.reasoning_content is string %}
            {%- set reasoning_content = message.reasoning_content %}
        {%- else %}
            {%- if '</think>' in content %}
                {%- set reasoning_content = content.split('</think>')[0].rstrip('\n').split('<think>')[-1].lstrip('\n') %}
                {%- set content = content.split('</think>')[-1].lstrip('\n') %}
            {%- endif %}
        {%- endif %}
        {%- set reasoning_content = reasoning_content|trim %}
        {%- if loop.index0 > ns.last_query_index %}
            {{- '<|im_start|>' + message.role + '\n<think>\n' + reasoning_content + '\n</think>\n\n' + content }}
        {%- else %}
            {{- '<|im_start|>' + message.role + '\n' + content }}
        {%- endif %}
        {%- if message.tool_calls and message.tool_calls is iterable and message.tool_calls is not mapping %}
            {%- for tool_call in message.tool_calls %}
                {%- if tool_call.function is defined %}
                    {%- set tool_call = tool_call.function %}
                {%- endif %}
                {%- if loop.first %}
                    {%- if content|trim %}
                        {{- '\n\n<tool_call>\n<function=' + tool_call.name + '>\n' }}
                    {%- else %}
                        {{- '<tool_call>\n<function=' + tool_call.name + '>\n' }}
                    {%- endif %}
                {%- else %}
                    {{- '\n<tool_call>\n<function=' + tool_call.name + '>\n' }}
                {%- endif %}
                {%- if tool_call.arguments is defined %}
                    {%- for args_name, args_value in tool_call.arguments|items %}
                        {{- '<parameter=' + args_name + '>\n' }}
                        {%- set args_value = args_value | tojson | safe if args_value is mapping or (args_value is sequence and args_value is not string) else args_value | string %}
                        {{- args_value }}
                        {{- '\n</parameter>\n' }}
                    {%- endfor %}
                {%- endif %}
                {{- '</function>\n</tool_call>' }}
            {%- endfor %}
        {%- endif %}
        {{- '<|im_end|>\n' }}
    {%- elif message.role == "tool" %}
        {%- if loop.previtem and loop.previtem.role != "tool" %}
            {{- '<|im_start|>user' }}
        {%- endif %}
        {{- '\n<tool_response>\n' }}
        {{- content }}
        {{- '\n</tool_response>' }}
        {%- if not loop.last and loop.nextitem.role != "tool" %}
            {{- '<|im_end|>\n' }}
        {%- elif loop.last %}
            {{- '<|im_end|>\n' }}
        {%- endif %}
    {%- else %}
        {{- raise_exception('Unexpected message role.') }}
    {%- endif %}
{%- endfor %}
{%- if add_generation_prompt %}
    {{- '<|im_start|>assistant\n' }}
    {%- if enable_thinking is defined and enable_thinking is false %}
        {{- '<think>\n\n</think>\n\n' }}
    {%- else %}
        {{- '<think>\n' }}
    {%- endif %}
{%- endif %}
'@
[IO.File]::WriteAllText((Join-Path $Folder 'ajax-nimbus.jinja'), ($template -replace "`r`n", "`n"))

$exe = $server.FullName.Substring($Folder.Length).TrimStart('\', '/')
$bat = @"
@echo off
cd /d "%~dp0"
"%~dp0$exe" -m ajax-base-Q4_K_M.gguf --lora ajax-adapter-f32.gguf --mmproj mmproj-ajax-f16.gguf --alias Ajax --jinja --chat-template-file ajax-nimbus.jinja -c $Context -np 1 --temp 1.0 --spec-type draft-mtp --spec-draft-n-max 3 --host 0.0.0.0 --port $Port
"@
$start = Join-Path $Folder 'start-ajax.bat'
[IO.File]::WriteAllText($start, (($bat -replace "`r`n", "`n") -replace "`n", "`r`n") + "`r`n", [Text.Encoding]::Default)

# Let only the addresses you gave reach it: Ajax has no password and answers anyone who can connect.
if (-not $NoFirewall) {
  Write-Host 'Windows will ask for permission to add a firewall rule.'
  $rule = "Remove-NetFirewallRule -DisplayName 'Ajax for Nimbus' -ErrorAction SilentlyContinue; " +
    "New-NetFirewallRule -DisplayName 'Ajax for Nimbus' -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port -RemoteAddress $NimbusIp -Program '$($server.FullName -replace "'", "''")'"
  $enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($rule))
  $p = Start-Process powershell -Verb RunAs -Wait -PassThru -ArgumentList "-NoProfile -EncodedCommand $enc"
  if ($p.ExitCode) { Write-Warning 'The firewall rule was not added. Nimbus may not be able to reach Ajax.' }
}
Write-Host "`nDone. Start Ajax with: $start"
Write-Host "Close any other model server on port $Port first."
Write-Host "Then run ajax-tune.ps1 -Context 65536: bots need more than 32K for real work, and it finds the fastest settings."
