# Membuat pemasang KasirGW untuk Windows. Pakai: npm run windows
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
Set-Location $root
npx tauri build --bundles nsis
if ($LASTEXITCODE) { throw 'Build Windows gagal' }
$ver = (Get-Content "$root\src-tauri\tauri.conf.json" -Raw | ConvertFrom-Json).version
New-Item -ItemType Directory -Force "$root\rilis" | Out-Null
Copy-Item "$root\target\release\bundle\nsis\KasirGW_${ver}_x64-setup.exe" "$root\rilis\KasirGW-$ver-Windows.exe" -Force
Write-Host "`nSelesai: rilis\KasirGW-$ver-Windows.exe"
