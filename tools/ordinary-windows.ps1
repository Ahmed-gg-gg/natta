# A fresh test machine is not what people have at home. This makes it similar: Windows runs no
# PowerShell scripts until somebody allows them, and the browsers showed their welcome pages long
# ago. Only for machines that are thrown away afterwards.
param([switch]$Browsers)
$ErrorActionPreference = 'Stop'
function Set-Value($key, $name, $value, $type) {
  if (-not (Test-Path $key)) { New-Item $key -Force | Out-Null }
  Set-ItemProperty $key $name $value -Type $type
}
Set-Value 'HKCU:\Software\Microsoft\PowerShell\1\ShellIds\Microsoft.PowerShell' ExecutionPolicy Restricted String
Set-Value 'HKLM:\SOFTWARE\Policies\Google\Chrome' BrowserSignin 0 DWord
Set-Value 'HKLM:\SOFTWARE\Policies\Microsoft\Edge' HideFirstRunExperience 1 DWord
foreach ($browser in 'Google\Chrome', 'Microsoft\Edge') {
  New-Item (Join-Path $env:LOCALAPPDATA "$browser\User Data\First Run") -ItemType File -Force | Out-Null
}
# When something goes wrong: what every PowerShell said, and which program started and ended when.
$transcripts = Join-Path $env:TEMP 'transcripts'
New-Item $transcripts -ItemType Directory -Force | Out-Null
Set-Value 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\PowerShell\Transcription' EnableTranscripting 1 DWord
Set-Value 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\PowerShell\Transcription' OutputDirectory $transcripts String
auditpol.exe /set /subcategory:'{0CCE922B-69AE-11D9-BED3-505054503030}' /success:enable | Out-Null
auditpol.exe /set /subcategory:'{0CCE922C-69AE-11D9-BED3-505054503030}' /success:enable | Out-Null
powershell.exe -NoProfile -Command 'Write-Host "PowerShell scripts are $(Get-ExecutionPolicy)"'

if ($Browsers) {
  # The very first start of a browser can take a quarter of a minute. Nobody has that every day.
  $chrome = Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'
  $edge = Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'
  foreach ($path in $chrome, $edge) {
    $name = [IO.Path]::GetFileNameWithoutExtension($path)
    Start-Process $path 'about:blank'
    for ($i = 0; $i -lt 90 -and -not (Get-Process $name -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0); $i++) { Start-Sleep -Milliseconds 500 }
    Start-Sleep 2
    Get-Process $name -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0 | ForEach-Object { [void]$_.CloseMainWindow() }
    Write-Host "The first window of $name took $($i / 2) s"
    Start-Sleep 2
  }
}
