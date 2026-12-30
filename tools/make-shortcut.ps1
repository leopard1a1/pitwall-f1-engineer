[CmdletBinding()]
param(
  [string]$Destination,
  [string]$Name = 'PitWall.lnk',
  [string]$Target,
  [switch]$UpdateRoot,
  [switch]$StartMenu
)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$start = Join-Path $root 'start.cmd'
$exe = Join-Path $root 'PitWall.exe'
$icon = Join-Path $root 'web\assets\pitwall.ico'

if (-not (Test-Path -LiteralPath $icon)) {
  throw "icon not found: $icon (run tools/make-icon.py first)"
}

if ($Target) {
  if (-not (Test-Path -LiteralPath $Target -PathType Leaf)) {
    throw "target not found: $Target"
  }
  $target = [IO.Path]::GetFullPath($Target)
  if ([IO.Path]::GetExtension($target) -ieq '.exe') {
    $iconLocation = "$target,0"
  } else {
    $iconLocation = "$icon,0"
  }
} elseif (Test-Path -LiteralPath $exe) {
  $target = $exe
  $iconLocation = "$exe,0"
} elseif (Test-Path -LiteralPath $start) {
  $target = $start
  $iconLocation = "$icon,0"
} else {
  throw "Neither PitWall.exe nor start.cmd was found in $root; pass -Target explicitly"
}

$workingDirectory = Split-Path -Parent $target

function Set-PitWallShortcut([string]$Path) {
  $shell = New-Object -ComObject WScript.Shell
  $shortcut = $shell.CreateShortcut($Path)
  $shortcut.TargetPath = $target
  $shortcut.Arguments = ''
  $shortcut.WorkingDirectory = $workingDirectory
  $shortcut.IconLocation = $iconLocation
  $shortcut.Description = 'PitWall - F1 Race Engineer'
  $shortcut.WindowStyle = 1
  $shortcut.Save()
  Write-Output $Path
}

if (-not $Destination) {
  if ($StartMenu) {
    $Destination = Join-Path ([Environment]::GetFolderPath('ApplicationData')) 'Microsoft\Windows\Start Menu\Programs'
  } else {
    $Destination = [Environment]::GetFolderPath('Desktop')
    if (-not $Destination) {
      $Destination = Join-Path $env:USERPROFILE 'Desktop'
    }
  }
}

$fullDestination = [IO.Path]::GetFullPath($Destination)
if ([IO.Path]::GetExtension($fullDestination) -ieq '.lnk') {
  $lnk = $fullDestination
} else {
  $lnk = Join-Path $fullDestination $Name
}

$parent = Split-Path -Parent $lnk
if (-not (Test-Path -LiteralPath $parent)) {
  New-Item -ItemType Directory -Path $parent -Force | Out-Null
}

Set-PitWallShortcut $lnk

if ($UpdateRoot) {
  Set-PitWallShortcut (Join-Path $root 'F1Engineer.lnk')
}

Write-Output "target : $target"
Write-Output "icon   : $iconLocation"
