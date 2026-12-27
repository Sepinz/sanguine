# Puts the page inside the program and builds sanguine.exe.
# Usage: ./build.ps1            build
#        ./build.ps1 -AssetsOnly    only refresh src/assets.blood (enough for blood check and blood test)
param([switch]$AssetsOnly)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$scripts = 'core', 'catalogs', 'more', 'room', 'rim', 'tube', 'cloud', 'deck', 'shelf', 'queue', 'sheets', 'match', 'files', 'find', 'lists', 'choose', 'spotify', 'bring', 'boot'
$utf8 = New-Object System.Text.UTF8Encoding($false)
function Read-Page([string]$path) {
    $text = [IO.File]::ReadAllText((Join-Path $PSScriptRoot "web/$path"), $utf8) -replace "`r`n", "`n"
    if ($text.Contains('"###')) { throw "web/$path contains the text that ends a raw string in Blood" }
    $text
}
$js = ($scripts | ForEach-Object { Read-Page "js/$_.js" }) -join "`n"
$parts = [ordered]@{ ASSET_HTML = Read-Page 'index.html'; ASSET_CSS = Read-Page 'app.css'; ASSET_JS = $js }

$out = "/// Made by build.ps1 from the files in web/. Change those instead.`nnamespace sanguine`n"
foreach ($name in $parts.Keys) { $out += "`npub const ${name}: str = r###`"" + $parts[$name] + "`"###`n" }
[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'src/assets.blood'), $out, $utf8)
if ($AssetsOnly) { return }

blood build -o sanguine.exe
if ($LASTEXITCODE -ne 0) { throw 'blood build failed' }
$size = [math]::Round((Get-Item sanguine.exe).Length / 1KB)
Write-Host "Built sanguine.exe ($size KB). Start it with ./sanguine.exe"
