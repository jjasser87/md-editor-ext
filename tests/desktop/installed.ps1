param([Parameter(Mandatory=$true)][string]$InstallDirectory)
$ErrorActionPreference = 'Stop'
# Check the actual installed payload, not only electron-builder's unpacked tree.
$folioExpected = @('Folio.exe', 'd3dcompiler_47.dll', 'dxcompiler.dll', 'dxil.dll',
  'ffmpeg.dll', 'vk_swiftshader.dll', 'vulkan-1.dll', 'resources\app.asar')
foreach ($folioFile in $folioExpected) {
  $folioPath = Join-Path $InstallDirectory $folioFile
  if (!(Test-Path -LiteralPath $folioPath -PathType Leaf)) { throw "Missing installed file: $folioPath" }
}
$folioLink = Join-Path ([Environment]::GetFolderPath('StartMenu')) 'Programs\Folio.lnk'
if (!(Test-Path -LiteralPath $folioLink)) { throw "Missing Start menu shortcut: $folioLink" }
$folioShell = New-Object -ComObject WScript.Shell
$folioTarget = $folioShell.CreateShortcut($folioLink).TargetPath
if ($folioTarget -ne (Join-Path $InstallDirectory 'Folio.exe')) { throw "Unexpected shortcut target: $folioTarget" }
if (!(Test-Path -LiteralPath $folioTarget)) { throw "Broken shortcut target: $folioTarget" }
Write-Output 'Installed payload and Start menu shortcut verified.'
