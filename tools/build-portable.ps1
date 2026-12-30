[CmdletBinding()]
param(
  [string]$NodePath
)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $root 'PitWall.exe'
if (-not (Test-Path -LiteralPath $exe)) {
  throw 'PitWall.exe not found. Run tools\build-launcher.cmd first.'
}

$packagePath = Join-Path $root 'package.json'
$package = [System.IO.File]::ReadAllText($packagePath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
$version = [string]$package.version

if (-not $NodePath) {
  $nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($nodeCommand) { $NodePath = $nodeCommand.Source }
}
if (-not $NodePath -or -not (Test-Path -LiteralPath $NodePath)) {
  throw 'node.exe not found. Pass -NodePath or install Node.js.'
}

$nodeVersion = (& $NodePath --version).Trim()
$major = 0
try {
  $major = [int](($nodeVersion.TrimStart('v') -split '\.')[0])
} catch { }
if ($major -lt 22) {
  throw "Node.js 22+ is required; found $nodeVersion."
}

$license = Join-Path $root 'launcher\Node-LICENSE.txt'
if (-not (Test-Path -LiteralPath $license)) {
  throw 'launcher\Node-LICENSE.txt not found.'
}

$distRoot = Join-Path $root 'dist'
$dist = Join-Path $distRoot 'PitWall'
if (Test-Path -LiteralPath $dist) {
  Remove-Item -LiteralPath $dist -Recurse -Force
}
New-Item -ItemType Directory -Path $dist -Force | Out-Null

Copy-Item -LiteralPath $exe -Destination (Join-Path $dist 'PitWall.exe')
foreach ($dir in @('server', 'shared', 'web', 'data')) {
  Copy-Item -LiteralPath (Join-Path $root $dir) -Destination (Join-Path $dist $dir) -Recurse
}
$shortcutCmd = Get-ChildItem -LiteralPath $root -Filter '*.cmd' -File |
  Where-Object { $_.Name -ne 'start.cmd' } |
  Select-Object -First 1
if (-not $shortcutCmd) {
  throw 'Shortcut creation .cmd not found in project root.'
}
Copy-Item -LiteralPath $shortcutCmd.FullName -Destination (Join-Path $dist $shortcutCmd.Name)

$docs = Join-Path $dist 'docs'
New-Item -ItemType Directory -Path $docs -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $root 'docs\screenshots') -Destination (Join-Path $docs 'screenshots') -Recurse

$tools = Join-Path $dist 'tools'
New-Item -ItemType Directory -Path $tools -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $root 'tools\make-shortcut.ps1') -Destination (Join-Path $tools 'make-shortcut.ps1')

Copy-Item -LiteralPath (Join-Path $root 'README.md') -Destination (Join-Path $dist 'README.md')
Copy-Item -LiteralPath (Join-Path $root 'launcher\PORTABLE-README.txt') -Destination (Join-Path $dist 'README.txt')

$runtime = Join-Path $dist 'runtime'
New-Item -ItemType Directory -Path $runtime -Force | Out-Null
Copy-Item -LiteralPath $NodePath -Destination (Join-Path $runtime 'node.exe')
Copy-Item -LiteralPath $license -Destination (Join-Path $runtime 'LICENSE')

$zip = Join-Path $distRoot ("PitWall-{0}-portable.zip" -f $version)
if (Test-Path -LiteralPath $zip) {
  Remove-Item -LiteralPath $zip -Force
}
Compress-Archive -Path (Join-Path $dist '*') -DestinationPath $zip -CompressionLevel Optimal

$exeSize = (Get-Item -LiteralPath (Join-Path $dist 'PitWall.exe')).Length
$nodeSize = (Get-Item -LiteralPath (Join-Path $runtime 'node.exe')).Length
$zipSize = (Get-Item -LiteralPath $zip).Length

Write-Output "Portable folder: $dist"
Write-Output "Portable zip   : $zip"
Write-Output ("Sizes          : launcher={0:N0} bytes, node={1:N0} bytes, zip={2:N0} bytes" -f $exeSize, $nodeSize, $zipSize)
Write-Output "Node version   : $nodeVersion"
