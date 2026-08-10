$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$packageJson = Get-Content -LiteralPath (Join-Path $root "package.json") -Raw | ConvertFrom-Json
$envPath = Join-Path $root ".env"
$artifactName = $packageJson.name

if (Test-Path -LiteralPath $envPath) {
  foreach ($line in Get-Content -LiteralPath $envPath) {
    $trimmed = $line.Trim()
    if ($trimmed.Length -eq 0 -or $trimmed.StartsWith("#")) {
      continue
    }

    $parts = $trimmed.Split("=", 2)
    if ($parts.Count -eq 2 -and $parts[0].Trim() -eq "ARTIFACT_NAME") {
      $artifactName = $parts[1].Trim().Trim('"')
    }
  }
}

$distDir = Join-Path $root "dist"
$sourceDir = Join-Path $distDir "win-unpacked"
$zipPath = Join-Path $distDir "$artifactName-$($packageJson.version)-x64-win-unpacked.zip"

if (-not (Test-Path -LiteralPath $sourceDir)) {
  throw "Missing unpacked build folder: $sourceDir"
}

if (Test-Path -LiteralPath $zipPath) {
  Remove-Item -LiteralPath $zipPath -Force
}

Compress-Archive -Path (Join-Path $sourceDir "*") -DestinationPath $zipPath -Force
Write-Host "Created $zipPath"
