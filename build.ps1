# Puts the page inside the program and builds sanguine.exe.
# Usage: ./build.ps1            build
#        ./build.ps1 -AssetsOnly    only refresh src/assets.blood (enough for blood check and blood test)
#        ./build.ps1 -Out test.exe     build beside a program that is running
param([switch]$AssetsOnly, [string]$Out = 'sanguine.exe')
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$scripts = 'core', 'catalogs', 'more', 'room', 'rim', 'tube', 'cloud', 'deck', 'shelf', 'queue', 'sheets', 'match', 'files', 'find', 'lists', 'choose', 'spotify', 'bring', 'boot'
$utf8 = New-Object System.Text.UTF8Encoding($false)
function Read-Page([string]$path) {
    [IO.File]::ReadAllText((Join-Path $PSScriptRoot "web/$path"), $utf8) -replace "`r`n", "`n"
}
# The page goes into the program packed, and to the browser the same way: a third of the size.
function ConvertTo-PackedConst([string]$name, [string]$text) {
    $raw = $utf8.GetBytes($text)
    $store = New-Object IO.MemoryStream
    $zip = New-Object IO.Compression.GZipStream($store, [IO.Compression.CompressionLevel]::Optimal, $true)
    $zip.Write($raw, 0, $raw.Length)
    $zip.Dispose()
    $bytes = $store.ToArray()
    "`npub const ${name}: [u8; $($bytes.Length)] = b`"\x" + ([BitConverter]::ToString($bytes).ToLower() -replace '-', '\x') + "`"`n"
}
# Part of the address of a script or style, so that a browser keeps it until its content changes.
function Get-Mark([string]$text) {
    $hash = [Security.Cryptography.SHA256]::Create().ComputeHash($utf8.GetBytes($text))
    ([BitConverter]::ToString($hash) -replace '-', '').Substring(0, 12).ToLower()
}
$js = ($scripts | ForEach-Object { Read-Page "js/$_.js" }) -join "`n"
$css = Read-Page 'app.css'
$html = (Read-Page 'index.html').Replace('/app.css"', "/app.css?$(Get-Mark $css)`"").Replace('/app.js"', "/app.js?$(Get-Mark $js)`"")
$parts = [ordered]@{ ASSET_HTML = $html; ASSET_CSS = $css; ASSET_JS = $js }

$source = "/// Made by build.ps1 from the files in web/. Change those instead.`nnamespace sanguine`n"
foreach ($name in $parts.Keys) { $source += ConvertTo-PackedConst $name $parts[$name] }
[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'src/assets.blood'), $source, $utf8)
if ($AssetsOnly) { return }

# Without this the program would only start on processors with AVX2, from about 2013 on.
$env:BLOOD_CPU = 'generic'
blood build --opt z --lto full -o $Out
if ($LASTEXITCODE -ne 0) { throw 'blood build failed' }
$size = [math]::Round((Get-Item $Out).Length / 1KB)
Write-Host "Built $Out ($size KB). Start it with ./sanguine.exe"
