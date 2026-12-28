# A fresh test machine is not what people have at home. This makes it similar: Windows runs no
# PowerShell scripts until somebody allows them, and the browsers showed their welcome pages long
# ago. Only for machines that are thrown away afterwards.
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
powershell.exe -NoProfile -Command 'Write-Host "PowerShell scripts are $(Get-ExecutionPolicy)"'
