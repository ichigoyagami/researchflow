$ErrorActionPreference = 'SilentlyContinue'
Remove-Item (Join-Path $env:APPDATA 'Microsoft\Word\STARTUP\ResearchFlow.dotm') -Force
Remove-Item 'HKCU:\Software\Microsoft\Office\16.0\Word\Security\Trusted Locations\ResearchFlow' -Recurse -Force
