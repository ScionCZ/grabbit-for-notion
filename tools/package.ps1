# Builds dist/snip-for-notion-<version>.zip for upload to the Chrome Web Store.
# Entries are written with forward slashes, which the Web Store expects.
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$version = (Get-Content (Join-Path $root "manifest.json") -Raw | ConvertFrom-Json).version
$dist = Join-Path $root "dist"
New-Item -ItemType Directory -Force $dist | Out-Null
$zipPath = Join-Path $dist "snip-for-notion-$version.zip"
if (Test-Path $zipPath) { Remove-Item $zipPath -Confirm:$false }

$include = "manifest.json", "_locales", "icons", "popup", "options", "src"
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
Write-Output "Created $zipPath"
