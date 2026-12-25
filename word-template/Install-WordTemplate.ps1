$ErrorActionPreference = 'Stop'
$logDirectory = Join-Path $env:LOCALAPPDATA 'ResearchFlow\logs'
$logFile = Join-Path $logDirectory 'word-template-install.log'
New-Item $logDirectory -ItemType Directory -Force | Out-Null

function Write-InstallLog([string]$message) {
  $line = "$(Get-Date -Format s) $message"
  Add-Content -Path $logFile -Value $line -Encoding UTF8
  Write-Host $message
}

try {
  $source = Join-Path $PSScriptRoot 'ResearchFlow.dotm'
  if (!(Test-Path $source)) {
    throw "The prebuilt Word template is missing: $source"
  }

  if (Get-Process WINWORD -ErrorAction SilentlyContinue) {
    Write-InstallLog 'Microsoft Word is open. Save your documents and close every Word window before continuing.'
    exit 10
  }

  $startup = Join-Path $env:APPDATA 'Microsoft\Word\STARTUP'
  $template = Join-Path $startup 'ResearchFlow.dotm'
  New-Item $startup -ItemType Directory -Force | Out-Null
  Copy-Item $source $template -Force

  Remove-Item 'HKCU:\Software\Microsoft\Office\Word\Addins\ResearchFlow.WordAddin.Connect' -Recurse -Force -ErrorAction SilentlyContinue
  Remove-ItemProperty 'HKCU:\Software\Microsoft\Office\16.0\WEF\Developer' -Name '{6e1d84ec-4e76-44ce-9c9a-47298c40d3ba}' -ErrorAction SilentlyContinue

  $trusted = 'HKCU:\Software\Microsoft\Office\16.0\Word\Security\Trusted Locations\ResearchFlow'
  New-Item $trusted -Force | Out-Null
  New-ItemProperty $trusted -Name Path -Value ($startup + '\') -PropertyType String -Force | Out-Null
  New-ItemProperty $trusted -Name AllowSubfolders -Value 1 -PropertyType DWord -Force | Out-Null

  Write-InstallLog "ResearchFlow.dotm copied to $template"
  exit 0
} catch {
  Write-InstallLog "Word integration failed: $($_.Exception.Message)"
  Write-Error $_.Exception.Message
  exit 1
}
