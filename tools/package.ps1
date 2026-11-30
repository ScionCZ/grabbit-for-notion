# Builds dist/grabbit-for-notion-<version>.zip for upload to the Chrome Web Store.
# Entries are written with forward slashes, which the Web Store expects.
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$manifest = Get-Content (Join-Path $root "manifest.json") -Raw | ConvertFrom-Json
$dist = Join-Path $root "dist"
New-Item -ItemType Directory -Force $dist | Out-Null
$zipPath = Join-Path $dist "grabbit-for-notion-$($manifest.version).zip"
if (Test-Path $zipPath) { Remove-Item $zipPath -Confirm:$false }

$include = "manifest.json", "_locales", "icons", "sidepanel", "options", "src"
foreach ($item in $include) {
  if (-not (Test-Path (Join-Path $root $item))) { throw "Missing $item" }
}

$zip = [System.IO.Compression.ZipFile]::Open($zipPath, "Create")
try {
  foreach ($item in $include) {
    Get-ChildItem (Join-Path $root $item) -Recurse -File | ForEach-Object {
      $name = $_.FullName.Substring($root.Length + 1).Replace("\", "/")
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $name) | Out-Null
    }
  }
} finally {
  $zip.Dispose()
}

# Every file the manifest points to must be in the package.
$zip = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
$names = $zip.Entries.FullName
$zip.Dispose()
$needed = @($manifest.side_panel.default_path, $manifest.options_ui.page, $manifest.background.service_worker) +
  @($manifest.icons.PSObject.Properties.Value)
$missing = $needed | Where-Object { $names -notcontains $_ }
if ($missing) { throw "Package is missing: $($missing -join ', ')" }
Write-Output "Created $zipPath ($($names.Count) files)"
