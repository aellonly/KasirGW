# Membuat APK KasirGW. Pakai: npm run apk
# Tambahkan -Dev untuk menjalankan langsung di HP yang tersambung USB.
param([switch]$Dev)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
Set-Location $root

if (-not $env:JAVA_HOME) { $env:JAVA_HOME = "$env:LOCALAPPDATA\Android\jdk-17" }
if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk" }
if (-not $env:NDK_HOME) {
  $env:NDK_HOME = (Get-ChildItem "$env:ANDROID_HOME\ndk" -Directory | Sort-Object { [version]$_.Name } | Select-Object -Last 1).FullName
}
foreach ($p in $env:JAVA_HOME, $env:ANDROID_HOME, $env:NDK_HOME) {
  if (-not (Test-Path $p)) { throw "Alat build tidak ditemukan: $p" }
}
$env:PATH = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:PATH"

if ($Dev) { npx tauri android dev; exit $LASTEXITCODE }

# Kunci tanda tangan dibuat sekali. Tanpa kunci yang sama, aplikasi tidak bisa diperbarui.
$gen = "$root\src-tauri\gen\android"
if (-not (Test-Path "$gen\keystore.properties")) {
  if (Test-Path "$gen\kasir.jks") { throw 'kasir.jks ada, tetapi keystore.properties hilang. Kembalikan dari cadangan.' }
  $bytes = [byte[]]::new(24)
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create(); $rng.GetBytes($bytes); $rng.Dispose()
  $env:KASIR_PASS = [Convert]::ToBase64String($bytes) -replace '[^A-Za-z0-9]', 'x'
  $ErrorActionPreference = 'Continue'
  & keytool -genkeypair -keystore "$gen\kasir.jks" -alias kasir -keyalg RSA -keysize 3072 -validity 10000 `
    -storepass:env KASIR_PASS -dname 'CN=Kasir' 2>&1 | Out-Null
  if ($LASTEXITCODE) { throw 'Kunci tanda tangan gagal dibuat' }
  $ErrorActionPreference = 'Stop'
  [IO.File]::WriteAllText("$gen\keystore.properties", "storeFile=kasir.jks`npassword=$env:KASIR_PASS`n")
  $env:KASIR_PASS = $null
}

npx tauri android build --apk --target aarch64 --target armv7
if ($LASTEXITCODE) { throw 'Build APK gagal' }
New-Item -ItemType Directory -Force "$root\rilis" | Out-Null
$ver = (Get-Content "$root\src-tauri\tauri.conf.json" -Raw | ConvertFrom-Json).version
Copy-Item "$gen\app\build\outputs\apk\universal\release\app-universal-release.apk" "$root\rilis\KasirGW-$ver.apk" -Force
Write-Host "`nSelesai: rilis\KasirGW-$ver.apk"
